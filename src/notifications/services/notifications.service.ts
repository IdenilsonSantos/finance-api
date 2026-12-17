import { maskSensitive } from '../../core/utils/sensitive-data';
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EmailService } from './email.service';
import { format, parseISO, addDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, gte, lte, lt, desc, count, SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../db/database.module';
import { APP_TIMEZONE, parseISODate, toISODate, todayISO } from '../../core/utils/date';
import * as schema from '../../db/schema';
import {
  DEFAULT_PREFS,
  NotifPrefs,
  UpdateNotificationPrefsDto,
} from '../dto/notification-prefs.dto';
import { NotificationsGateway } from '../gateways/notifications.gateway';
import {
  transferCreatedTemplate,
  scheduledTransactionExecutedTemplate,
  goalCompletedTemplate,
  goalDeadlineReminderTemplate,
  budgetAlertTemplate,
  billsReminderTemplate,
  invoiceDueTemplate,
  workspaceInviteTemplate,
  passwordResetTemplate,
  emailVerificationTemplate,
} from '../email-templates';

function formatDate(isoDate: string): string {
  return format(parseISO(isoDate), "dd 'de' MMMM 'de' yyyy", { locale: ptBR });
}

function formatMonth(yearMonth: string): string {
  return format(parseISO(`${yearMonth}-01`), "MMMM 'de' yyyy", { locale: ptBR });
}

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly emailService: EmailService,
    @Inject(DRIZZLE) private readonly db: NodePgDatabase<typeof schema>,
    @Inject(forwardRef(() => NotificationsGateway))
    private readonly gateway: NotificationsGateway,
  ) {}

  async getNotifications(userId: string, page = 1, limit = 20, read?: boolean) {
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [eq(schema.notification.userId, userId)];
    if (read !== undefined) conditions.push(eq(schema.notification.read, read));
    const where = and(...conditions);

    const items = await this.db
      .select()
      .from(schema.notification)
      .where(where)
      .orderBy(desc(schema.notification.createdAt))
      .limit(limit)
      .offset(offset);

    const [{ total }] = await this.db
      .select({ total: count() })
      .from(schema.notification)
      .where(where);

    const totalNum = Number(total);
    return {
      data: items,
      total: totalNum,
      page,
      limit,
      totalPages: Math.ceil(totalNum / limit),
    };
  }

  async getUnreadCount(userId: string): Promise<number> {
    const rows = await this.db
      .select({ id: schema.notification.id })
      .from(schema.notification)
      .where(
        and(
          eq(schema.notification.userId, userId),
          eq(schema.notification.read, false),
        ),
      );
    return rows.length;
  }

  async markAsRead(userId: string, notificationId: string): Promise<void> {
    await this.db
      .update(schema.notification)
      .set({ read: true })
      .where(
        and(
          eq(schema.notification.id, notificationId),
          eq(schema.notification.userId, userId),
        ),
      );
  }

  async markAllAsRead(userId: string): Promise<void> {
    await this.db
      .update(schema.notification)
      .set({ read: true })
      .where(eq(schema.notification.userId, userId));
  }

  async deleteRead(userId: string): Promise<void> {
    await this.db
      .delete(schema.notification)
      .where(
        and(
          eq(schema.notification.userId, userId),
          eq(schema.notification.read, true),
        ),
      );
  }

  async deleteOne(userId: string, notificationId: string): Promise<void> {
    await this.db
      .delete(schema.notification)
      .where(
        and(
          eq(schema.notification.id, notificationId),
          eq(schema.notification.userId, userId),
        ),
      );
  }

  async deleteAll(userId: string): Promise<void> {
    await this.db
      .delete(schema.notification)
      .where(eq(schema.notification.userId, userId));
  }

  async markAsUnread(userId: string, notificationId: string): Promise<void> {
    await this.db
      .update(schema.notification)
      .set({ read: false })
      .where(
        and(
          eq(schema.notification.id, notificationId),
          eq(schema.notification.userId, userId),
        ),
      );
  }

  private async createNotification(
    userId: string,
    type: string,
    title: string,
    body: string,
  ): Promise<void> {
    const [row] = await this.db
      .insert(schema.notification)
      .values({ userId, type, title: maskSensitive(title), body: maskSensitive(body) })
      .returning();

    this.gateway.emitNewNotification(userId, row);
    const count = await this.getUnreadCount(userId);
    this.gateway.emitUnreadCount(userId, count);
  }

  async getPrefs(userId: string): Promise<NotifPrefs> {
    const row = await this.db
      .select()
      .from(schema.notificationPrefs)
      .where(eq(schema.notificationPrefs.userId, userId))
      .limit(1)
      .then((r) => r[0]);

    if (!row) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(row.prefs as object) };
  }

  async updatePrefs(userId: string, dto: UpdateNotificationPrefsDto): Promise<NotifPrefs> {
    const current = await this.getPrefs(userId);
    const merged = { ...current, ...dto };

    await this.db
      .insert(schema.notificationPrefs)
      .values({ userId, prefs: merged })
      .onConflictDoUpdate({
        target: schema.notificationPrefs.userId,
        set: { prefs: merged, updatedAt: new Date() },
      });

    return merged;
  }

  /**
   * Notifica todos os membros do workspace (as finanças são compartilhadas).
   * A notificação no app é sempre criada; o e-mail segue a preferência de
   * cada membro.
   */
  async notifyWorkspace(
    workspaceId: string,
    pref: keyof NotifPrefs,
    notification: { title: string; body: string },
    emailSend: (email: string) => Promise<void>,
  ): Promise<void> {
    const members = await this.workspaceRecipients(workspaceId);

    for (const member of members) {
      await this.createNotification(
        member.userId,
        pref,
        notification.title,
        notification.body,
      ).catch(() => {});

      const prefs = await this.getPrefs(member.userId);
      if (prefs[pref]) {
        await emailSend(member.email).catch((err: unknown) => {
          console.error('[NotificationsService] Failed to send email:', err);
        });
      }
    }
  }

  private async workspaceRecipients(workspaceId: string): Promise<{ userId: string; email: string }[]> {
    return this.db
      .select({ userId: schema.workspaceMember.userId, email: schema.user.email })
      .from(schema.workspaceMember)
      .innerJoin(schema.user, eq(schema.workspaceMember.userId, schema.user.id))
      .where(eq(schema.workspaceMember.workspaceId, workspaceId));
  }

  @Cron(CronExpression.EVERY_DAY_AT_8AM, { timeZone: APP_TIMEZONE })
  async handleGoalDeadlineReminders(): Promise<void> {
    const today = todayISO();
    const in7days = toISODate(addDays(parseISODate(today), 7));

    const goals = await this.db
      .select({
        name: schema.goal.name,
        deadline: schema.goal.deadline,
        targetAmount: schema.goal.targetAmount,
        currentAmount: schema.goal.currentAmount,
        workspaceId: schema.goal.workspaceId,
      })
      .from(schema.goal)
      .where(
        and(
          gte(schema.goal.deadline, today),
          lte(schema.goal.deadline, in7days),
          lt(schema.goal.currentAmount, schema.goal.targetAmount),
        ),
      );

    for (const goal of goals) {
      const percentDone = Math.round((goal.currentAmount / goal.targetAmount) * 100);
      const remaining = formatBRL(goal.targetAmount - goal.currentAmount);
      const deadline = formatDate(goal.deadline!);

      await this.notifyWorkspace(
        goal.workspaceId,
        'goalDeadline',
        {
          title: `Meta "${goal.name}" vence em breve`,
          body: `Faltam ${remaining} para atingir sua meta. Prazo: ${deadline}.`,
        },
        (email) =>
          this.sendGoalDeadlineReminder({
            to: email,
            goalName: goal.name,
            deadline: goal.deadline!,
            targetAmount: goal.targetAmount,
            currentAmount: goal.currentAmount,
            percentDone,
          }),
      );
    }
  }

  async sendScheduledTransactionExecuted(params: {
    to: string;
    description: string;
    amount: number;
    type: 'income' | 'expense';
    date: string;
  }) {
    const amount = formatBRL(params.amount);
    const date = formatDate(params.date);
    await this.emailService.send({
      to: params.to,
      subject: `Transação agendada executada: ${params.description}`,
      html: scheduledTransactionExecutedTemplate({
        description: params.description,
        amount,
        type: params.type,
        date,
      }),
    });
  }

  async sendTransferCreated(params: {
    to: string;
    fromAccount: string;
    toAccount: string;
    amount: number;
    date: string;
  }) {
    const amount = formatBRL(params.amount);
    const date = formatDate(params.date);
    await this.emailService.send({
      to: params.to,
      subject: `Transferência realizada: ${amount}`,
      html: transferCreatedTemplate({
        fromAccount: params.fromAccount,
        toAccount: params.toAccount,
        amount,
        date,
      }),
    });
  }

  async sendGoalCompleted(params: {
    to: string;
    goalName: string;
    targetAmount: number;
  }) {
    const amount = formatBRL(params.targetAmount);
    await this.emailService.send({
      to: params.to,
      subject: `Meta atingida: ${params.goalName}`,
      html: goalCompletedTemplate({
        goalName: params.goalName,
        targetAmount: amount,
      }),
    });
  }

  async sendBudgetAlert(params: {
    to: string;
    category: string;
    percent: number;
    spentAmount: number;
    budgetAmount: number;
    month: string;
  }) {
    const spent = formatBRL(params.spentAmount);
    const budget = formatBRL(params.budgetAmount);
    const month = formatMonth(params.month);
    const isExceeded = params.percent >= 100;
    await this.emailService.send({
      to: params.to,
      subject: isExceeded
        ? `Orçamento esgotado: ${params.category} em ${month}`
        : `Alerta de orçamento: ${params.category} está em ${params.percent}%`,
      html: budgetAlertTemplate({
        category: params.category,
        percent: params.percent,
        spentAmount: spent,
        budgetAmount: budget,
        month,
      }),
    });
  }

  async sendBillsReminder(params: {
    to: string;
    items: { description: string; amount: number; when: string; kind: 'pay' | 'receive' }[];
    hasOverdue: boolean;
  }) {
    await this.emailService.send({
      to: params.to,
      subject: params.hasOverdue ? 'Você tem contas atrasadas' : 'Contas vencendo em breve',
      html: billsReminderTemplate({
        hasOverdue: params.hasOverdue,
        items: params.items.map((i) => ({ ...i, amount: formatBRL(i.amount) })),
      }),
    });
  }

  async sendInvoiceDue(params: {
    to: string;
    cardName: string;
    amount: number;
    dueDate: string;
    when: string;
  }) {
    await this.emailService.send({
      to: params.to,
      subject: `Fatura do ${params.cardName} ${params.when}`,
      html: invoiceDueTemplate({
        cardName: params.cardName,
        amount: formatBRL(params.amount),
        dueDate: formatDate(params.dueDate),
        when: params.when,
      }),
    });
  }

  async sendWorkspaceInvite(params: {
    to: string;
    inviterName: string;
    workspaceName: string;
    acceptUrl: string;
  }) {
    await this.emailService.send({
      to: params.to,
      subject: `${params.inviterName} convidou você para o workspace ${params.workspaceName}`,
      html: workspaceInviteTemplate({
        inviterName: params.inviterName,
        workspaceName: params.workspaceName,
        acceptUrl: params.acceptUrl,
      }),
    });
  }

  async sendPasswordReset(params: { to: string; resetUrl: string }): Promise<void> {
    await this.emailService.send({
      to: params.to,
      subject: 'Redefinição de senha — Finance App',
      html: passwordResetTemplate({ resetUrl: params.resetUrl }),
    });
  }

  async sendEmailVerification(params: { to: string; verifyUrl: string }): Promise<void> {
    await this.emailService.send({
      to: params.to,
      subject: 'Confirme seu e-mail — Finance App',
      html: emailVerificationTemplate({ verifyUrl: params.verifyUrl }),
    });
  }

  async sendGoalDeadlineReminder(params: {
    to: string;
    goalName: string;
    deadline: string;
    targetAmount: number;
    currentAmount: number;
    percentDone: number;
  }) {
    const target = formatBRL(params.targetAmount);
    const current = formatBRL(params.currentAmount);
    const deadline = formatDate(params.deadline);
    await this.emailService.send({
      to: params.to,
      subject: `Lembrete de meta: ${params.goalName} vence em ${deadline}`,
      html: goalDeadlineReminderTemplate({
        goalName: params.goalName,
        deadline,
        targetAmount: target,
        currentAmount: current,
        percentDone: params.percentDone,
      }),
    });
  }
}
