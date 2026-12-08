/** @jest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DesktopUpdateGate } from '@/components/desktop/DesktopUpdateGate';
import {
  getDesktopRuntimeInfo,
  openExternalUrl,
  type DesktopRuntimeState,
} from '@/lib/desktopRuntime';

jest.mock('@/lib/desktopRuntime', () => ({
  getDesktopRuntimeInfo: jest.fn(),
  hasDesktopCapability: jest.fn(() => true),
  openExternalUrl: jest.fn().mockResolvedValue({ status: 'opened' }),
}));

const releaseUrl = 'https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.1';

const desktop = (productVersion: string): DesktopRuntimeState => ({
  kind: 'desktop',
  productVersion,
  protocolVersion: 2,
  platform: 'windows',
  arch: 'x64',
  capabilities: ['desktop.begin_google_oauth', 'desktop.open_external_url', 'desktop.save_file.v1'],
});

function manifest(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    latestVersion: '0.5.1',
    minimumDesktopVersion: '0.5.0',
    forceUpdate: false,
    desktopProtocolVersion: 2,
    releaseUrl,
    webCommit: '1111111111111111111111111111111111111111',
    ...overrides,
  };
}

function mockFetch(value: unknown, ok = true) {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: jest.fn().mockResolvedValue({ ok, json: async () => value }),
  });
}

describe('DesktopUpdateGate', () => {
  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: undefined });
  });

  it('renders nothing in browser mode', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ kind: 'browser' });
    const { container } = render(<DesktopUpdateGate />);
    await waitFor(() => expect(getDesktopRuntimeInfo).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('renders nothing for a current supported desktop', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(desktop('0.5.1'));
    mockFetch(manifest());
    const { container } = render(<DesktopUpdateGate />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('shows a dismissible optional update banner', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(desktop('0.5.0'));
    mockFetch(manifest());
    render(<DesktopUpdateGate />);
    expect((await screen.findByRole('status')).textContent).toContain('Keco Desktop 0.5.1 is available');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss update' }));
    expect(screen.queryByRole('status')).toBeNull();
    expect(localStorage.getItem('keco-desktop-update-dismissed-version')).toBe('0.5.1');
  });

  it('blocks desktops below the minimum supported version', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(desktop('0.4.9'));
    mockFetch(manifest());
    render(<DesktopUpdateGate />);
    expect((await screen.findByRole('dialog')).textContent).toContain('must update Keco Desktop');
    expect(screen.getByRole('button', { name: 'Update Keco Desktop' })).toBeTruthy();
  });

  it('treats legacy clients as optional normally and blocking when forced', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ kind: 'legacy-unknown' });
    mockFetch(manifest());
    render(<DesktopUpdateGate />);
    expect((await screen.findByRole('status')).textContent).toContain('older Keco Desktop');

    jest.clearAllMocks();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ kind: 'legacy-unknown' });
    mockFetch(manifest({ forceUpdate: true }));
    render(<DesktopUpdateGate />);
    expect((await screen.findByRole('dialog')).textContent).toContain('must update Keco Desktop');
  });

  it('does not claim current status when the update service fails', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(desktop('0.5.1'));
    mockFetch({ error: 'desktop_update_unavailable' }, false);
    const { container } = render(<DesktopUpdateGate />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(container.textContent).not.toContain('up to date');
  });

  it('opens official releases natively for current clients and copies the URL for legacy clients', async () => {
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue(desktop('0.4.9'));
    mockFetch(manifest());
    render(<DesktopUpdateGate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Keco Desktop' }));
    expect(openExternalUrl).toHaveBeenCalledWith(releaseUrl, 'support', 'new-tab');

    jest.clearAllMocks();
    jest.mocked(getDesktopRuntimeInfo).mockResolvedValue({ kind: 'legacy-unknown' });
    mockFetch(manifest({ forceUpdate: true }));
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<DesktopUpdateGate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy release URL' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(releaseUrl));
  });
});
