import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MembersService } from './members.service';

const WS = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

describe('MembersService.acceptInvite', () => {
  let invite: Record<string, unknown>;
  let inviteRepository: { findByToken: jest.Mock; markAccepted: jest.Mock };
  let memberRepository: { findByWorkspaceAndUser: jest.Mock; create: jest.Mock };
  let userEmail: string | undefined;
  let service: MembersService;
  const trx = { tag: 'trx' };

  beforeEach(() => {
    invite = {
      id: 'inv-1',
      workspaceId: WS,
      invitedEmail: 'Convidado@Email.com',
      role: 'member',
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
    };
    userEmail = 'convidado@email.com';
    inviteRepository = {
      findByToken: jest.fn().mockImplementation(() => Promise.resolve(invite)),
      markAccepted: jest.fn().mockResolvedValue(true),
    };
    memberRepository = {
      findByWorkspaceAndUser: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    };
    const select = () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(userEmail ? [{ email: userEmail }] : []),
        }),
      }),
    });
    const db = {
      select,
      transaction: (fn: (t: unknown) => Promise<unknown>) => fn(trx),
    };
    service = new MembersService(
      memberRepository as any,
      inviteRepository as any,
      {} as any,
      {} as any,
      { log: jest.fn() } as any,
      db as any,
    );
  });

  it('aceita quando o e-mail logado é o convidado (sem diferenciar maiúsculas)', async () => {
    await service.acceptInvite('tok', USER);
    expect(inviteRepository.markAccepted).toHaveBeenCalledWith('inv-1', trx);
    expect(memberRepository.create).toHaveBeenCalledWith(
      { workspaceId: WS, userId: USER, role: 'member' },
      trx,
    );
  });

  it('recusa quem não é o e-mail convidado', async () => {
    userEmail = 'outra@pessoa.com';
    await expect(service.acceptInvite('tok', USER)).rejects.toThrow(ForbiddenException);
    expect(memberRepository.create).not.toHaveBeenCalled();
    expect(inviteRepository.markAccepted).not.toHaveBeenCalled();
  });

  it('recusa quando outro aceite concorrente já marcou o convite', async () => {
    inviteRepository.markAccepted.mockResolvedValue(false);
    await expect(service.acceptInvite('tok', USER)).rejects.toThrow(BadRequestException);
    expect(memberRepository.create).not.toHaveBeenCalled();
  });
});
