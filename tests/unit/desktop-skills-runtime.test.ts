/** @jest-environment jsdom */

import {
  DesktopSkillError,
  installSkill,
  refreshSkillCatalog,
  setSkillEnabled,
  uninstallSkill,
  upgradeSkill,
} from '@/lib/desktopRuntime';

const installBridge = (invoke: jest.Mock) => {
  Object.defineProperty(window, 'zero', { configurable: true, value: { invoke } });
};

describe('desktop Skills runtime', () => {
  afterEach(() => {
    Object.defineProperty(window, 'zero', { configurable: true, value: undefined });
  });

  it('sends only the stable Skill id to native install and upgrade', async () => {
    const invoke = jest.fn().mockResolvedValue({
      status: 'completed',
      operationId: '0123456789abcdef0123456789abcdef',
    });
    installBridge(invoke);

    await expect(installSkill('keco-create-map')).resolves.toEqual({
      status: 'completed',
      operationId: '0123456789abcdef0123456789abcdef',
    });
    await upgradeSkill('keco-create-map');

    expect(invoke.mock.calls).toEqual([
      ['desktop.skills_install', { skillId: 'keco-create-map' }],
      ['desktop.skills_upgrade', { skillId: 'keco-create-map' }],
    ]);
  });

  it('uses fixed payloads for refresh enable disable and uninstall', async () => {
    const invoke = jest.fn(async (command: string) => {
      if (command === 'desktop.skills_refresh_catalog') return { status: 'refreshed' };
      if (command === 'desktop.skills_uninstall') {
        return { status: 'completed', skillId: 'keco-create-map' };
      }
      return { status: 'completed' };
    });
    installBridge(invoke);

    await refreshSkillCatalog();
    await setSkillEnabled('keco-create-map', false);
    await setSkillEnabled('keco-create-map', true);
    await uninstallSkill('keco-create-map');

    expect(invoke.mock.calls).toEqual([
      ['desktop.skills_refresh_catalog', {}],
      ['desktop.skills_set_enabled', { skillId: 'keco-create-map', enabled: false }],
      ['desktop.skills_set_enabled', { skillId: 'keco-create-map', enabled: true }],
      ['desktop.skills_uninstall', { skillId: 'keco-create-map' }],
    ]);
  });

  it('rejects local mutations in a browser', async () => {
    await expect(installSkill('keco-create-map')).rejects.toMatchObject({
      name: 'DesktopSkillError',
      code: 'desktop_required',
    });
  });

  it.each(['', 'Keco-Create-Map', '../skill', 'two--hyphens'])(
    'rejects invalid Skill id %j before native invocation',
    async (skillId) => {
      const invoke = jest.fn();
      installBridge(invoke);

      await expect(installSkill(skillId)).rejects.toMatchObject({ code: 'invalid_request' });
      expect(invoke).not.toHaveBeenCalled();
    },
  );

  it('maps only stable native failures without leaking native details', async () => {
    installBridge(jest.fn().mockRejectedValue(Object.assign(
      new Error('catalog_unavailable'),
      { code: 'handler_failed', detail: 'C:/Users/private/catalog.json' },
    )));

    await expect(installSkill('keco-create-map')).rejects.toEqual(
      expect.objectContaining({
        name: 'DesktopSkillError',
        code: 'catalog_unavailable',
        message: 'The official Skills catalog is not available yet.',
      }),
    );
    await expect(installSkill('keco-create-map')).rejects.not.toThrow('C:/Users/private');
  });

  it.each([
    {},
    { status: 'completed' },
    { status: 'completed', operationId: 'short' },
    { status: 'completed', operationId: '0123456789abcdef0123456789abcdef', extra: true },
    { status: 'failed', operationId: '0123456789abcdef0123456789abcdef' },
  ])('rejects malformed install results', async (value) => {
    installBridge(jest.fn().mockResolvedValue(value));

    await expect(installSkill('keco-create-map')).rejects.toBeInstanceOf(DesktopSkillError);
    await expect(installSkill('keco-create-map')).rejects.toMatchObject({
      code: 'invalid_agent_response',
    });
  });
});
