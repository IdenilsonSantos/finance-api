import { PgDialect } from 'drizzle-orm/pg-core';
import { DrizzleWorkspaceInviteRepository } from './drizzle-workspace-invite.repository';

describe('DrizzleWorkspaceInviteRepository.hasPendingForEmail', () => {
  it('compara o e-mail sem diferenciar maiúsculas (convite para Maria@x.com, cadastro como maria@x.com)', async () => {
    let where: any;
    const db = {
      query: {
        workspaceInvite: {
          findFirst: (args: { where: unknown }) => {
            where = args.where;
            return Promise.resolve(undefined);
          },
        },
      },
    };
    await new DrizzleWorkspaceInviteRepository(db as any).hasPendingForEmail('maria@x.com');
    const { sql, params } = new PgDialect().sqlToQuery(where);
    expect(sql).toMatch(/lower\("workspaceInvite"\."invitedEmail"\) = lower\(\$\d+\)/);
    expect(params).toContain('maria@x.com');
  });
});
