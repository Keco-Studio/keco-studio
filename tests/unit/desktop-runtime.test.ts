/** @jest-environment jsdom */

import { Blob as NodeBlob } from 'node:buffer';
import {
  DesktopAgentStatusContractError,
  DesktopMcpStatusContractError,
  DesktopRuntimeContractError,
  MAX_DESKTOP_FILE_BYTES,
  connectDesktopMcp,
  disconnectDesktopMcp,
  getDesktopAgentStatus,
  getDesktopMcpStatus,
  getDesktopRuntimeInfo,
  hasDesktopCapability,
  openExternalUrl,
  saveBlob,
  type DesktopCapability,
  type DesktopRuntimeState,
} from '@/lib/desktopRuntime';

const installBridge = (invoke: jest.Mock) => {
  Object.defineProperty(window, 'zero', { configurable: true, value: { invoke } });
};

describe('desktop runtime adapter', () => {
  afterEach(() => {
    Object.defineProperty(window, 'zero', { configurable: true, value: undefined });
    jest.restoreAllMocks();
  });

  it('returns trusted native runtime information', async () => {
    const invoke = jest.fn().mockResolvedValue({
      productVersion: '0.5.1',
      protocolVersion: 2,
      platform: 'windows',
      arch: 'x64',
      capabilities: [
        'desktop.begin_google_oauth',
        'desktop.open_external_url',
        'desktop.save_file.v1',
      ],
    });
    installBridge(invoke);

    await expect(getDesktopRuntimeInfo()).resolves.toEqual({
      kind: 'desktop',
      productVersion: '0.5.1',
      protocolVersion: 2,
      platform: 'windows',
      arch: 'x64',
      capabilities: [
        'desktop.begin_google_oauth',
        'desktop.open_external_url',
        'desktop.save_file.v1',
      ],
    });
    expect(invoke).toHaveBeenCalledWith('desktop.get_runtime_info', {});
  });

  it('accepts supported optional capabilities without requiring them from older desktops', async () => {
    const invoke = jest.fn().mockResolvedValue({
      productVersion: '0.5.0',
      protocolVersion: 3,
      platform: 'windows',
      arch: 'x64',
      capabilities: [
        'desktop.begin_google_oauth',
        'desktop.open_external_url',
        'desktop.save_file.v1',
        'desktop.skills.v1',
        'desktop.mcp.v1',
      ],
    });
    installBridge(invoke);

    await expect(getDesktopRuntimeInfo()).resolves.toMatchObject({
      kind: 'desktop',
      capabilities: expect.arrayContaining(['desktop.skills.v1', 'desktop.mcp.v1']),
    });
  });

  it.each([
    [{ status: 'disconnected' }, { status: 'disconnected' }],
    [{ status: 'connecting' }, { status: 'connecting' }],
    [{ status: 'connected', toolCount: 7 }, { status: 'connected', toolCount: 7 }],
    [{ status: 'error', reason: 'login_required' }, { status: 'error', reason: 'login_required' }],
  ])('returns a strictly validated Keco MCP status', async (nativeStatus, expected) => {
    const invoke = jest.fn().mockResolvedValue(nativeStatus);
    installBridge(invoke);

    await expect(getDesktopMcpStatus()).resolves.toEqual(expected);
    expect(invoke).toHaveBeenCalledWith('desktop.mcp_status', {});
  });

  it.each([
    {},
    { status: 'connected', toolCount: -1 },
    { status: 'connected', toolCount: 1.5 },
    { status: 'connected', toolCount: 7, accessToken: 'must-not-pass' },
    { status: 'error', reason: 'native_secret_detail' },
    { status: 'disconnected', detail: 'internal' },
  ])('rejects malformed or over-permissive Keco MCP status data', async (value) => {
    installBridge(jest.fn().mockResolvedValue(value));

    await expect(getDesktopMcpStatus()).rejects.toBeInstanceOf(DesktopMcpStatusContractError);
  });

  it('starts and disconnects Keco MCP through the fixed empty-payload commands', async () => {
    const invoke = jest.fn()
      .mockResolvedValueOnce({ status: 'started' })
      .mockResolvedValueOnce({ status: 'cancelled' })
      .mockResolvedValueOnce({ status: 'disconnected' });
    installBridge(invoke);

    await expect(connectDesktopMcp()).resolves.toEqual({ status: 'started' });
    await expect(disconnectDesktopMcp()).resolves.toEqual({ status: 'cancelled' });
    await expect(disconnectDesktopMcp()).resolves.toEqual({ status: 'disconnected' });
    expect(invoke.mock.calls).toEqual([
      ['desktop.mcp_connect', {}],
      ['desktop.mcp_disconnect', {}],
      ['desktop.mcp_disconnect', {}],
    ]);
  });

  it('distinguishes browsers from legacy desktop clients', async () => {
    await expect(getDesktopRuntimeInfo()).resolves.toEqual({ kind: 'browser' });

    const invoke = jest.fn().mockRejectedValue(
      Object.assign(new Error('unknown command'), { code: 'unknown_command' }),
    );
    installBridge(invoke);
    await expect(getDesktopRuntimeInfo()).resolves.toEqual({ kind: 'legacy-unknown' });
  });

  it.each([
    { productVersion: 'v0.5.1', protocolVersion: 2, platform: 'windows', arch: 'x64', capabilities: [] },
    { productVersion: '0.5.1', protocolVersion: '2', platform: 'windows', arch: 'x64', capabilities: [] },
    { productVersion: '0.5.1', protocolVersion: 2, platform: 'linux', arch: 'x64', capabilities: [] },
    { productVersion: '0.5.1', protocolVersion: 2, platform: 'windows', arch: 'x86_64', capabilities: [] },
    { productVersion: '0.5.1', protocolVersion: 2, platform: 'windows', arch: 'x64', capabilities: ['desktop.unknown'] },
  ])('rejects malformed successful native runtime data', async (value) => {
    installBridge(jest.fn().mockResolvedValue(value));

    await expect(getDesktopRuntimeInfo()).rejects.toBeInstanceOf(DesktopRuntimeContractError);
  });

  it('checks capabilities only on validated desktop state', () => {
    const capability: DesktopCapability = 'desktop.save_file.v1';
    const state: DesktopRuntimeState = {
      kind: 'desktop',
      productVersion: '0.5.1',
      protocolVersion: 2,
      platform: 'macos',
      arch: 'arm64',
      capabilities: [capability],
    };

    expect(hasDesktopCapability(state, capability)).toBe(true);
    expect(hasDesktopCapability(state, 'desktop.open_external_url')).toBe(false);
    expect(hasDesktopCapability({ kind: 'legacy-unknown' }, capability)).toBe(false);
    expect(hasDesktopCapability({ kind: 'browser' }, capability)).toBe(false);
  });

  it('returns a strictly validated connected Agent and Skills Runtime status', async () => {
    const invoke = jest.fn().mockResolvedValue({
      status: 'connected',
      skillsRuntime: 'available',
      skills: [
        { id: 'keco-create-map', activeVersion: '1.2.0', enabled: true, status: 'ready' },
        { id: 'keco-evaluate-game', activeVersion: '2.0.1', enabled: false, status: 'disabled' },
      ],
    });
    installBridge(invoke);

    await expect(getDesktopAgentStatus()).resolves.toEqual({
      kind: 'connected',
      skillsRuntime: 'available',
      skills: [
        { id: 'keco-create-map', activeVersion: '1.2.0', enabled: true, status: 'ready' },
        { id: 'keco-evaluate-game', activeVersion: '2.0.1', enabled: false, status: 'disabled' },
      ],
    });
    expect(invoke).toHaveBeenCalledWith('desktop.get_agent_status', {});
  });

  it.each(['agent_unavailable', 'invalid_agent_response'] as const)(
    'returns the stable unavailable Agent reason %s',
    async (reason) => {
      installBridge(jest.fn().mockResolvedValue({
        status: 'unavailable',
        skillsRuntime: 'unavailable',
        reason,
      }));

      await expect(getDesktopAgentStatus()).resolves.toEqual({
        kind: 'unavailable',
        skillsRuntime: 'unavailable',
        reason,
      });
    },
  );

  it('distinguishes a legacy Desktop from a failed Agent status check', async () => {
    const unknownCommand = Object.assign(new Error('internal native detail'), {
      code: 'unknown_command',
    });
    installBridge(jest.fn().mockRejectedValue(unknownCommand));
    await expect(getDesktopAgentStatus()).resolves.toEqual({ kind: 'legacy-unknown' });

    installBridge(jest.fn().mockRejectedValue(new Error('secret native detail')));
    await expect(getDesktopAgentStatus()).rejects.toThrow('Unable to read Keco Desktop Agent status.');
    await expect(getDesktopAgentStatus()).rejects.not.toThrow('secret native detail');
  });

  it.each([
    {},
    { status: 'connected', skillsRuntime: 'available', skills: [], extra: true },
    { status: 'connected', skillsRuntime: 'unavailable', skills: [] },
    { status: 'connected', skillsRuntime: 'available', skills: {} },
    { status: 'connected', skillsRuntime: 'available', skills: [{}] },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: '', activeVersion: '1.0.0', enabled: true, status: 'ready' },
    ] },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: 'same', activeVersion: '1.0.0', enabled: true, status: 'ready' },
      { id: 'same', activeVersion: '2.0.0', enabled: false, status: 'disabled' },
    ] },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: 'keco-create-map', activeVersion: 1, enabled: true, status: 'ready' },
    ] },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: 'keco-create-map', activeVersion: '1.0.0', enabled: 'yes', status: 'ready' },
    ] },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: 'keco-create-map', activeVersion: '1.0.0', enabled: true, status: 'ready', path: '/private' },
    ] },
    { status: 'unavailable', skillsRuntime: 'unavailable', reason: 'native_crashed' },
    { status: 'unavailable', skillsRuntime: 'unavailable', reason: 'agent_unavailable', detail: 'secret' },
    { status: 'unavailable', skillsRuntime: 'available', reason: 'agent_unavailable' },
    { status: 'connected', skillsRuntime: 'available', skills: [
      { id: 'a'.repeat(257), activeVersion: '1.0.0', enabled: true, status: 'ready' },
    ] },
  ])('rejects malformed or over-permissive Agent status data', async (value) => {
    installBridge(jest.fn().mockResolvedValue(value));

    await expect(getDesktopAgentStatus()).rejects.toBeInstanceOf(DesktopAgentStatusContractError);
  });

  it('uses the browser external-link fallback when no bridge exists', async () => {
    const open = jest.spyOn(window, 'open').mockImplementation(() => null);

    await expect(openExternalUrl('https://docs.example.com', 'content', 'new-tab'))
      .resolves.toEqual({ status: 'opened' });
    expect(open).toHaveBeenCalledWith('https://docs.example.com', '_blank', 'noopener,noreferrer');
  });

  it('streams desktop files in sequential 256 KiB chunks', async () => {
    const invoke = jest.fn(async (command: string) => {
      if (command === 'desktop.save_file_begin') return { status: 'ready', transferId: 'transfer-1' };
      if (command === 'desktop.save_file_finish') return { status: 'saved' };
      return { status: 'accepted' };
    });
    installBridge(invoke);
    const bytes = new Uint8Array(256 * 1024 + 7);
    bytes.fill(65);

    await expect(saveBlob(new NodeBlob([bytes]) as Blob, 'folder/report.bin', 'application/octet-stream'))
      .resolves.toEqual({ status: 'saved' });
    expect(invoke.mock.calls[0]).toEqual(['desktop.save_file_begin', {
      suggestedName: 'folder_report.bin',
      mimeType: 'application/octet-stream',
      totalBytes: bytes.length,
    }]);
    const chunks = invoke.mock.calls.filter(([command]) => command === 'desktop.save_file_chunk');
    expect(chunks).toHaveLength(2);
    expect(chunks.map(([, payload]) => payload.offset)).toEqual([0, 256 * 1024]);
    expect(chunks[0][1].data).toHaveLength(349528);
    expect(chunks[1][1].data).toBe('QUFBQUFBQQ==');
    expect(invoke.mock.calls.at(-1)).toEqual([
      'desktop.save_file_finish',
      { transferId: 'transfer-1' },
    ]);
  });

  it('preserves native save-dialog cancellation without sending chunks', async () => {
    const invoke = jest.fn().mockResolvedValue({ status: 'cancelled' });
    installBridge(invoke);

    await expect(saveBlob(new NodeBlob(['hello']) as Blob, 'report.txt', 'text/plain'))
      .resolves.toEqual({ status: 'cancelled' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('applies the 64 MiB limit only to native desktop saves', async () => {
    const oversized = { size: MAX_DESKTOP_FILE_BYTES + 1, type: 'application/octet-stream' } as Blob;
    const createObjectURL = jest.fn(() => 'blob:large');
    Object.defineProperties(URL, {
      createObjectURL: { configurable: true, value: createObjectURL },
      revokeObjectURL: { configurable: true, value: jest.fn() },
    });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await expect(saveBlob(oversized, 'large.bin')).resolves.toEqual({ status: 'saved' });
    expect(createObjectURL).toHaveBeenCalledWith(oversized);

    const invoke = jest.fn();
    installBridge(invoke);
    await expect(saveBlob(oversized, 'large.bin')).rejects.toThrow('64 MiB');
    expect(invoke).not.toHaveBeenCalled();
  });
});
