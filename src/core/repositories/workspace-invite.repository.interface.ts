import { WorkspaceInviteEntity, InviteRole } from '../entities/workspace-invite.entity';

export interface CreateInviteData {
  workspaceId: string;
  invitedEmail: string;
  role: InviteRole;
  token: string;
  expiresAt: Date;
  createdBy: string;
}

export interface IWorkspaceInviteRepository {
  create(data: CreateInviteData): Promise<WorkspaceInviteEntity>;
  findByToken(token: string): Promise<WorkspaceInviteEntity | null>;
  findByWorkspace(workspaceId: string): Promise<WorkspaceInviteEntity[]>;
  findPendingByEmail(workspaceId: string, email: string): Promise<WorkspaceInviteEntity | null>;
  /** Há convite não aceito e não vencido para este e-mail, em qualquer workspace? */
  hasPendingForEmail(email: string): Promise<boolean>;
  /** Marca como aceito só se ainda estiver pendente; retorna se marcou. */
  markAccepted(id: string, trx?: any): Promise<boolean>;
  delete(id: string): Promise<void>;
}

export const IWorkspaceInviteRepository = Symbol('IWorkspaceInviteRepository');
