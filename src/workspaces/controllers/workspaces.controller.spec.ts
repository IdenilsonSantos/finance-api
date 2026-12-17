import { ForbiddenException } from '@nestjs/common';
import { WorkspacesController } from './workspaces.controller';

const MEMBER_WS = '11111111-1111-4111-8111-111111111111';
const OTHER_WS = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

describe('WorkspacesController — :id deve ser o workspace validado pelo guard', () => {
  const workspacesService = {
    findById: jest.fn().mockResolvedValue({ id: MEMBER_WS }),
    update: jest.fn().mockResolvedValue({}),
  };
  const membersService = {
    getMembers: jest.fn().mockResolvedValue([]),
    inviteMember: jest.fn().mockResolvedValue(undefined),
    removeMember: jest.fn().mockResolvedValue(undefined),
    updateMemberRole: jest.fn().mockResolvedValue(undefined),
    leaveWorkspace: jest.fn().mockResolvedValue(undefined),
  };
  const activityService = { getActivity: jest.fn().mockResolvedValue([]) };
  const controller = new WorkspacesController(
    workspacesService as any,
    membersService as any,
    activityService as any,
  );
  const admin = { role: 'admin' };

  beforeEach(() => jest.clearAllMocks());

  it('recusa editar outro workspace mesmo sendo admin do workspace do header', () => {
    expect(() => controller.update(MEMBER_WS, OTHER_WS, { name: 'x' }, admin)).toThrow(
      ForbiddenException,
    );
    expect(workspacesService.update).not.toHaveBeenCalled();
  });

  it('edita quando :id e header coincidem', async () => {
    await controller.update(MEMBER_WS, MEMBER_WS, { name: 'x' }, admin);
    expect(workspacesService.update).toHaveBeenCalledWith(MEMBER_WS, { name: 'x' });
  });

  it.each([
    ['findOne', (c: WorkspacesController) => c.findOne(MEMBER_WS, OTHER_WS)],
    ['getMembers', (c: WorkspacesController) => c.getMembers(MEMBER_WS, OTHER_WS)],
    [
      'inviteMember',
      (c: WorkspacesController) => c.inviteMember(MEMBER_WS, OTHER_WS, USER, { email: 'a@a.com' }),
    ],
    ['removeMember', (c: WorkspacesController) => c.removeMember(MEMBER_WS, OTHER_WS, USER, USER)],
    [
      'updateMemberRole',
      (c: WorkspacesController) =>
        c.updateMemberRole(MEMBER_WS, OTHER_WS, USER, USER, { role: 'member' }),
    ],
    ['leaveWorkspace', (c: WorkspacesController) => c.leaveWorkspace(MEMBER_WS, OTHER_WS, USER)],
    ['getActivity', (c: WorkspacesController) => c.getActivity(MEMBER_WS, OTHER_WS)],
  ])('%s recusa :id diferente do header', (_name, call) => {
    expect(() => call(controller)).toThrow(ForbiddenException);
  });
});
