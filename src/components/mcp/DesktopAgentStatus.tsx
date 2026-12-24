'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDesktopBridge,
  getDesktopAgentStatus,
  getDesktopRuntimeInfo,
  type DesktopAgentStatus as AgentStatus,
  type DesktopRuntimeState,
} from '@/lib/desktopRuntime';
import styles from '@/app/(dashboard)/mcp/page.module.css';
import DesktopMcpConnection from './DesktopMcpConnection';
import DesktopSkillsManager from './DesktopSkillsManager';

type AgentCheckState = AgentStatus | { kind: 'loading' } | { kind: 'failed' };

type RuntimeView = Extract<DesktopRuntimeState, { kind: 'desktop' }>;

export default function DesktopAgentStatus() {
  const [bridgeAvailable, setBridgeAvailable] = useState(false);
  const [runtime, setRuntime] = useState<DesktopRuntimeState | { kind: 'loading' } | { kind: 'failed' }>({
    kind: 'loading',
  });
  const [agentState, setAgentState] = useState<AgentCheckState>({ kind: 'loading' });
  const [mcpRefreshKey, setMcpRefreshKey] = useState(0);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(false);

  // Keep the browser page pixel-for-pixel unchanged, including before the
  // asynchronous runtime check resolves. Desktop SSR hydrates this on the
  // client once its native bridge exists.
  const checkAgent = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setMcpRefreshKey((current) => current + 1);
    setAgentState({ kind: 'loading' });
    try {
      const result = await getDesktopAgentStatus();
      if (mountedRef.current && requestId === requestIdRef.current) setAgentState(result);
    } catch {
      if (mountedRef.current && requestId === requestIdRef.current) setAgentState({ kind: 'failed' });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let current = true;
    if (!getDesktopBridge()) {
      setRuntime({ kind: 'browser' });
      return () => {
        current = false;
        mountedRef.current = false;
        requestIdRef.current += 1;
      };
    }
    setBridgeAvailable(true);
    void getDesktopRuntimeInfo().then((result) => {
      if (!current) return;
      setRuntime(result);
      if (result.kind === 'desktop') void checkAgent();
    }).catch(() => {
      if (current) {
        setRuntime({ kind: 'failed' });
        setAgentState({ kind: 'failed' });
      }
    });
    return () => {
      current = false;
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, [checkAgent]);

  if (!bridgeAvailable || runtime.kind === 'browser') return null;

  const desktopRuntime = runtime.kind === 'desktop' ? runtime : undefined;
  const title = desktopRuntime ? desktopIdentity(desktopRuntime) : 'Keco Desktop';
  const state = runtime.kind === 'legacy-unknown'
    ? { kind: 'legacy-unknown' as const }
    : runtime.kind === 'failed'
      ? { kind: 'failed' as const }
      : agentState;

  return (
    <section className={styles.section} aria-labelledby="local-agent-heading">
      <div className={styles.sectionHeading}>
        <div className={styles.agentHeadingRow}>
          <div>
            <h2 id="local-agent-heading">Local Agent</h2>
            <p>{title}</p>
          </div>
          {desktopRuntime && (
            <button className={styles.agentCheckButton} type="button" onClick={checkAgent}>
              Check again
            </button>
          )}
        </div>
      </div>

      {state.kind === 'loading' && <p className={styles.agentMessage}>Checking local Agent…</p>}
      {state.kind === 'connected' && (
        <ConnectedStatus
          status={state}
          managementAvailable={Boolean(desktopRuntime?.capabilities.includes('desktop.skills.v1'))}
          onChanged={checkAgent}
        />
      )}
      {state.kind === 'unavailable' && (
        <div className={styles.agentUnavailable} role="status">
          <span>Local Agent unavailable</span>
          <span>Skills Runtime unavailable</span>
        </div>
      )}
      {state.kind === 'legacy-unknown' && (
        <div className={styles.agentMessage} role="status">
          Install the latest Keco Desktop to check the local Agent.
        </div>
      )}
      {state.kind === 'failed' && (
        <div className={styles.agentError} role="alert">
          <span>Could not check the local Agent. Try again.</span>
        </div>
      )}
      {desktopRuntime?.capabilities.includes('desktop.mcp.v1') && (
        <DesktopMcpConnection refreshKey={mcpRefreshKey} />
      )}
    </section>
  );
}

function ConnectedStatus({
  status,
  managementAvailable,
  onChanged,
}: {
  status: Extract<AgentStatus, { kind: 'connected' }>;
  managementAvailable: boolean;
  onChanged: () => Promise<void>;
}) {
  return (
    <>
      <div className={styles.agentConnected} role="status">
        <span>Agent connected</span>
        <span>Skills Runtime available</span>
      </div>
      <p className={styles.agentMessage}>Installed Skills · {status.skills.length}</p>
      {status.skills.length === 0 ? (
        <p className={styles.agentMessage}>No local Skills installed.</p>
      ) : (
        <ul className={styles.agentSkillList} aria-label="Installed local Skills">
          {status.skills.map((skill) => (
            <li className={styles.agentSkillRow} key={skill.id}>
              <span className={styles.agentSkillName}>{skill.id}</span>
              <span>{skill.activeVersion}</span>
              <span>{skill.enabled ? 'Enabled' : 'Disabled'}</span>
              <span>{skill.status}</span>
            </li>
          ))}
        </ul>
      )}
      {managementAvailable && <DesktopSkillsManager skills={status.skills} onChanged={onChanged} />}
    </>
  );
}

function desktopIdentity(runtime: RuntimeView): string {
  const platform = runtime.platform === 'windows'
    ? `Windows ${runtime.arch}`
    : `macOS ${runtime.arch === 'arm64' ? 'Apple Silicon' : 'Intel'}`;
  return `Keco Desktop ${runtime.productVersion} · ${platform}`;
}
