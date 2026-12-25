'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  connectDesktopMcp,
  disconnectDesktopMcp,
  getDesktopMcpStatus,
  type DesktopMcpErrorReason,
  type DesktopMcpStatus,
} from '@/lib/desktopRuntime';
import styles from '@/app/(dashboard)/mcp/page.module.css';

const POLL_INTERVAL_MS = 1500;
type ViewState = DesktopMcpStatus | { status: 'checking' };

export default function DesktopMcpConnection({ refreshKey }: { refreshKey: number }) {
  const [state, setState] = useState<ViewState>({ status: 'checking' });
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mountedRef = useRef(false);
  const requestIdRef = useRef(0);

  const clearPoll = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = undefined;
  }, []);

  const checkStatus = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    clearPoll();
    try {
      const next = await getDesktopMcpStatus();
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setState(next);
      if (next.status === 'connecting') {
        timerRef.current = setTimeout(() => void checkStatus(), POLL_INTERVAL_MS);
      }
    } catch {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setState({ status: 'error', reason: 'service_unavailable' });
      }
    }
  }, [clearPoll]);

  useEffect(() => {
    mountedRef.current = true;
    void checkStatus();
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      clearPoll();
    };
  }, [checkStatus, clearPoll, refreshKey]);

  const connect = async () => {
    setBusy(true);
    try {
      await connectDesktopMcp();
      setState({ status: 'connecting' });
      await checkStatus();
    } catch {
      setState({ status: 'error', reason: 'service_unavailable' });
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      const result = await disconnectDesktopMcp();
      if (result.status === 'disconnected') {
        clearPoll();
        setState({ status: 'disconnected' });
      }
    } catch {
      setState({ status: 'error', reason: 'service_unavailable' });
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <div className={styles.mcpConnection}>
      <div className={styles.mcpConnectionHeading}>
        <div>
          <h3>Keco MCP</h3>
          <p>Give local Skills access to your Keco account tools.</p>
        </div>
        <McpAction state={state} busy={busy} onConnect={connect} onDisconnect={disconnect} onCheck={checkStatus} />
      </div>
      <McpState state={state} />
    </div>
  );
}

function McpAction({
  state,
  busy,
  onConnect,
  onDisconnect,
  onCheck,
}: {
  state: ViewState;
  busy: boolean;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onCheck: () => Promise<void>;
}) {
  if (state.status === 'connected') {
    return (
      <button className={styles.skillDangerButton} type="button" disabled={busy} onClick={() => void onDisconnect()}>
        {busy ? 'Disconnecting…' : 'Disconnect Keco MCP'}
      </button>
    );
  }
  if (state.status === 'connecting') {
    return <button className={styles.skillActionButton} type="button" disabled>Connecting…</button>;
  }
  if (state.status === 'error' && state.reason !== 'login_required') {
    return (
      <button className={styles.skillActionButton} type="button" disabled={busy} onClick={() => void onCheck()}>
        Check again
      </button>
    );
  }
  return (
    <button className={styles.skillActionButton} type="button" disabled={busy} onClick={() => void onConnect()}>
      {busy ? 'Connecting…' : 'Connect Keco MCP'}
    </button>
  );
}

function McpState({ state }: { state: ViewState }) {
  if (state.status === 'checking') return <p className={styles.mcpState}>Checking Keco MCP…</p>;
  if (state.status === 'disconnected') return <p className={styles.mcpState}>Not connected</p>;
  if (state.status === 'connecting') return <p className={styles.mcpState}>Waiting for sign-in…</p>;
  if (state.status === 'connected') {
    return <p className={`${styles.mcpState} ${styles.mcpStateConnected}`}>{state.toolCount} tools available</p>;
  }
  return <p className={styles.mcpStateError} role="alert">{mcpErrorMessage(state.reason)}</p>;
}

function mcpErrorMessage(reason: DesktopMcpErrorReason): string {
  const messages: Record<DesktopMcpErrorReason, string> = {
    login_required: 'Sign in to connect Keco MCP.',
    network_unavailable: 'Keco MCP could not reach the network.',
    service_unavailable: 'Keco MCP is temporarily unavailable.',
    invalid_server_response: 'Keco MCP returned an invalid response.',
  };
  return messages[reason];
}
