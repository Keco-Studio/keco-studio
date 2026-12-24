/** @jest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DesktopAgentStatus from '@/components/mcp/DesktopAgentStatus';
import {
  getDesktopAgentStatus,
  getDesktopMcpStatus,
  getDesktopRuntimeInfo,
} from '@/lib/desktopRuntime';

jest.mock('@/lib/desktopRuntime', () => ({
  getDesktopBridge: () => typeof window !== 'undefined' ? window.zero : undefined,
  getDesktopAgentStatus: jest.fn(),
  getDesktopMcpStatus: jest.fn(),
  getDesktopRuntimeInfo: jest.fn(),
  connectDesktopMcp: jest.fn(),
  disconnectDesktopMcp: jest.fn(),
  installSkill: jest.fn(),
  refreshSkillCatalog: jest.fn(),
  setSkillEnabled: jest.fn(),
  uninstallSkill: jest.fn(),
}));

const runtime = {
  kind: 'desktop' as const,
  productVersion: '0.5.0',
  protocolVersion: 2,
  platform: 'windows' as const,
  arch: 'x64' as const,
  capabilities: [],
};

const connected = (skills: Array<{
  id: string;
  activeVersion: string;
  enabled: boolean;
  status: string;
}> = []) => ({ kind: 'connected' as const, skillsRuntime: 'available' as const, skills });

describe('DesktopAgentStatus', () => {
  beforeEach(() => {
    jest.mocked(getDesktopRuntimeInfo).mockReset();
    jest.mocked(getDesktopAgentStatus).mockReset();
    jest.mocked(getDesktopMcpStatus).mockReset();
    jest.mocked(getDesktopMcpStatus).mockResolvedValue({ status: 'disconnected' });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'zero', { configurable: true, value: undefined });
  });

  const installDesktopBridge = () => {
    Object.defineProperty(window, 'zero', {
      configurable: true,
      value: { invoke: jest.fn() },
    });
  };

  it('renders nothing for browser sessions', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ kind: 'browser' });

    const { container } = render(<DesktopAgentStatus />);
    await waitFor(() => expect(container.innerHTML).toBe(''));
    expect(container.innerHTML).toBe('');
    expect(getDesktopAgentStatus).not.toHaveBeenCalled();
    expect(screen.queryByText('Keco MCP')).toBeNull();
  });

  it('shows Desktop identity while the Agent check is in progress', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(runtime);
    jest.mocked(getDesktopAgentStatus).mockReturnValue(new Promise(() => {}));

    render(<DesktopAgentStatus />);
    expect(await screen.findByText('Keco Desktop 0.5.0 · Windows x64')).toBeTruthy();
    expect(screen.getByText('Checking local Agent…')).toBeTruthy();
  });

  it('shows connected Agent, Skills Runtime, and an empty Skills state', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(runtime);
    jest.mocked(getDesktopAgentStatus).mockResolvedValue(connected());

    render(<DesktopAgentStatus />);
    expect(await screen.findByText('Agent connected')).toBeTruthy();
    expect(screen.getByText('Skills Runtime available')).toBeTruthy();
    expect(screen.getByText('No local Skills installed.')).toBeTruthy();
    expect(screen.getByText('Installed Skills · 0')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Official Skills' })).toBeNull();
  });

  it('shows Skill management only when the desktop declares the capability', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({
      ...runtime,
      protocolVersion: 3,
      capabilities: ['desktop.skills.v1'],
    });
    jest.mocked(getDesktopAgentStatus).mockResolvedValue(connected());

    render(<DesktopAgentStatus />);
    expect(await screen.findByRole('heading', { name: 'Official Skills' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Install Keco Create Map' })).toBeTruthy();
  });

  it('shows Keco MCP controls only when the desktop declares the MCP capability', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({
      ...runtime,
      protocolVersion: 3,
      capabilities: ['desktop.mcp.v1'],
    });
    jest.mocked(getDesktopAgentStatus).mockResolvedValue(connected());

    render(<DesktopAgentStatus />);
    expect(await screen.findByRole('heading', { name: 'Keco MCP' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect Keco MCP' })).toBeTruthy();
  });

  it('shows each installed Skill and its version, enabled state, and status', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ ...runtime, platform: 'macos', arch: 'arm64' });
    jest.mocked(getDesktopAgentStatus).mockResolvedValue(connected([
      { id: 'keco-create-map', activeVersion: '1.2.0', enabled: true, status: 'ready' },
      { id: 'keco-evaluate-game', activeVersion: '2.0.1', enabled: false, status: 'disabled' },
    ]));

    render(<DesktopAgentStatus />);
    expect(await screen.findByText('Keco Desktop 0.5.0 · macOS Apple Silicon')).toBeTruthy();
    expect(screen.getByText('keco-create-map')).toBeTruthy();
    expect(screen.getByText('1.2.0')).toBeTruthy();
    expect(screen.getByText('Enabled')).toBeTruthy();
    expect(screen.getByText('ready')).toBeTruthy();
    expect(screen.getByText('keco-evaluate-game')).toBeTruthy();
    expect(screen.getByText('2.0.1')).toBeTruthy();
    expect(screen.getByText('Disabled')).toBeTruthy();
    expect(screen.getByText('Installed Skills · 2')).toBeTruthy();
  });

  it('shows unavailable and legacy Desktop guidance', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(runtime);
    jest.mocked(getDesktopAgentStatus).mockResolvedValue({
      kind: 'unavailable',
      skillsRuntime: 'unavailable',
      reason: 'agent_unavailable',
    });

    const first = render(<DesktopAgentStatus />);
    expect(await screen.findByText('Local Agent unavailable')).toBeTruthy();
    first.unmount();

    jest.mocked(getDesktopAgentStatus).mockResolvedValue({ kind: 'legacy-unknown' });
    render(<DesktopAgentStatus />);
    expect(await screen.findByText('Install the latest Keco Desktop to check the local Agent.'))
      .toBeTruthy();
  });

  it('offers a retry after failure and ignores a stale response', async () => {
    installDesktopBridge();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(runtime);
    let resolveFirst!: (value: ReturnType<typeof connected>) => void;
    jest.mocked(getDesktopAgentStatus)
      .mockRejectedValueOnce(new Error('native detail'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(connected([
        { id: 'latest-skill', activeVersion: '3.0.0', enabled: true, status: 'ready' },
      ]));

    render(<DesktopAgentStatus />);
    const checkButtons = await screen.findAllByRole('button', { name: 'Check again' });
    fireEvent.click(checkButtons[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Check again' })[0]);

    expect(await screen.findByText('latest-skill')).toBeTruthy();
    resolveFirst(connected([{ id: 'stale-skill', activeVersion: '1.0.0', enabled: true, status: 'ready' }]));
    await waitFor(() => expect(screen.queryByText('stale-skill')).toBeNull());
  });
});
