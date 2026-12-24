/** @jest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DesktopMcpConnection from '@/components/mcp/DesktopMcpConnection';
import {
  connectDesktopMcp,
  disconnectDesktopMcp,
  getDesktopMcpStatus,
} from '@/lib/desktopRuntime';

jest.mock('@/lib/desktopRuntime', () => ({
  connectDesktopMcp: jest.fn(),
  disconnectDesktopMcp: jest.fn(),
  getDesktopMcpStatus: jest.fn(),
}));

describe('DesktopMcpConnection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(connectDesktopMcp).mockReset();
    jest.mocked(disconnectDesktopMcp).mockReset();
    jest.mocked(getDesktopMcpStatus).mockReset();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it('connects through the native bridge and polls only while authorization is pending', async () => {
    jest.mocked(getDesktopMcpStatus)
      .mockResolvedValueOnce({ status: 'disconnected' })
      .mockResolvedValueOnce({ status: 'connecting' })
      .mockResolvedValueOnce({ status: 'connected', toolCount: 7 });
    jest.mocked(connectDesktopMcp).mockResolvedValue({ status: 'started' });

    render(<DesktopMcpConnection refreshKey={0} />);
    expect(await screen.findByText('Not connected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Keco MCP' }));

    await waitFor(() => expect(connectDesktopMcp).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Waiting for sign-in…')).toBeTruthy();
    await jest.advanceTimersByTimeAsync(1500);
    expect(await screen.findByText('7 tools available')).toBeTruthy();

    await jest.advanceTimersByTimeAsync(3000);
    expect(getDesktopMcpStatus).toHaveBeenCalledTimes(3);
  });

  it('disconnects only after the native confirmation succeeds', async () => {
    jest.mocked(getDesktopMcpStatus).mockResolvedValue({ status: 'connected', toolCount: 4 });
    jest.mocked(disconnectDesktopMcp)
      .mockResolvedValueOnce({ status: 'cancelled' })
      .mockResolvedValueOnce({ status: 'disconnected' });

    render(<DesktopMcpConnection refreshKey={0} />);
    expect(await screen.findByText('4 tools available')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Keco MCP' }));
    await waitFor(() => expect(disconnectDesktopMcp).toHaveBeenCalledTimes(1));
    expect(screen.getByText('4 tools available')).toBeTruthy();

    const disconnectAgain = await screen.findByRole('button', { name: 'Disconnect Keco MCP' });
    fireEvent.click(disconnectAgain);
    expect(await screen.findByText('Not connected')).toBeTruthy();
  });

  it('shows only stable public error guidance', async () => {
    jest.mocked(getDesktopMcpStatus).mockResolvedValue({
      status: 'error',
      reason: 'network_unavailable',
    });

    render(<DesktopMcpConnection refreshKey={0} />);
    expect(await screen.findByText('Keco MCP could not reach the network.')).toBeTruthy();
    expect(screen.queryByText(/token|secret/i)).toBeNull();
  });
});
