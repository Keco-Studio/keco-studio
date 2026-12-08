'use client';

import { useEffect, useState } from 'react';
import {
  getDesktopRuntimeInfo,
  hasDesktopCapability,
  openExternalUrl,
  type DesktopRuntimeState,
} from '@/lib/desktopRuntime';
import { compareProductVersions } from '@/lib/desktopUpdateManifest';
import styles from './DesktopUpdateGate.module.css';

const DISMISSED_VERSION_KEY = 'keco-desktop-update-dismissed-version';

type DesktopUpdateManifest = {
  latestVersion: string;
  minimumDesktopVersion: string;
  forceUpdate: boolean;
  releaseUrl: string;
};

type UpdateState = {
  runtime: DesktopRuntimeState;
  manifest: DesktopUpdateManifest;
};

export function DesktopUpdateGate() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let runtime: DesktopRuntimeState;
      try {
        runtime = await getDesktopRuntimeInfo();
      } catch {
        return;
      }
      if (cancelled || runtime.kind === 'browser') return;

      try {
        const response = await fetch('/api/desktop/version', { cache: 'no-store' });
        if (!response.ok) return;
        const value = await response.json() as unknown;
        const manifest = parseUpdateManifest(value);
        if (cancelled) return;
        setDismissed(window.localStorage.getItem(DISMISSED_VERSION_KEY) === manifest.latestVersion);
        setState({ runtime, manifest });
      } catch {
        // Update-service failure must never be presented as a current-version claim.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state || !shouldShowUpdate(state.runtime, state.manifest, dismissed)) return null;

  const required = isRequiredUpdate(state.runtime, state.manifest);
  const legacy = state.runtime.kind === 'legacy-unknown'
    || !hasDesktopCapability(state.runtime, 'desktop.open_external_url');
  const openRelease = () => {
    if (legacy) return;
    void openExternalUrl(state.manifest.releaseUrl, 'support', 'new-tab');
  };
  const copyReleaseUrl = () => {
    void navigator.clipboard?.writeText(state.manifest.releaseUrl);
  };

  if (required) {
    return (
      <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="desktop-update-title">
        <div className={styles.dialog}>
          <h2 id="desktop-update-title">Update Keco Desktop</h2>
          <p>Your Keco Desktop version is no longer supported. You must update Keco Desktop to continue.</p>
          {legacy ? (
            <LegacyActions copyReleaseUrl={copyReleaseUrl} releaseUrl={state.manifest.releaseUrl} />
          ) : (
            <button type="button" onClick={openRelease}>Update Keco Desktop</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.banner} role="status">
      <span>
        {legacy
          ? 'You are using an older Keco Desktop version.'
          : `Keco Desktop ${state.manifest.latestVersion} is available.`}
      </span>
      {legacy ? (
        <LegacyActions copyReleaseUrl={copyReleaseUrl} releaseUrl={state.manifest.releaseUrl} />
      ) : (
        <button type="button" onClick={openRelease}>Update</button>
      )}
      <button
        type="button"
        aria-label="Dismiss update"
        onClick={() => {
          window.localStorage.setItem(DISMISSED_VERSION_KEY, state.manifest.latestVersion);
          setDismissed(true);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}

function LegacyActions({ copyReleaseUrl, releaseUrl }: { copyReleaseUrl: () => void; releaseUrl: string }) {
  return (
    <div className={styles.legacyActions}>
      <button type="button" onClick={copyReleaseUrl}>Copy release URL</button>
      <a href={releaseUrl}>{releaseUrl}</a>
    </div>
  );
}

function shouldShowUpdate(
  runtime: DesktopRuntimeState,
  manifest: DesktopUpdateManifest,
  dismissed: boolean,
): boolean {
  if (isRequiredUpdate(runtime, manifest)) return true;
  if (dismissed) return false;
  if (runtime.kind === 'legacy-unknown') return true;
  if (runtime.kind === 'browser') return false;
  return compareProductVersions(runtime.productVersion, manifest.latestVersion) < 0;
}

function isRequiredUpdate(runtime: DesktopRuntimeState, manifest: DesktopUpdateManifest): boolean {
  if (manifest.forceUpdate) return true;
  if (runtime.kind === 'legacy-unknown') return false;
  if (runtime.kind === 'browser') return false;
  return compareProductVersions(runtime.productVersion, manifest.minimumDesktopVersion) < 0;
}

function parseUpdateManifest(value: unknown): DesktopUpdateManifest {
  if (!value || typeof value !== 'object') throw new Error('Invalid update manifest');
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.latestVersion !== 'string'
    || typeof candidate.minimumDesktopVersion !== 'string'
    || typeof candidate.forceUpdate !== 'boolean'
    || typeof candidate.releaseUrl !== 'string'
    || !candidate.releaseUrl.startsWith('https://github.com/Keco-Studio/keco-desktop/releases/tag/')
  ) throw new Error('Invalid update manifest');
  compareProductVersions(candidate.latestVersion, candidate.minimumDesktopVersion);
  return {
    latestVersion: candidate.latestVersion,
    minimumDesktopVersion: candidate.minimumDesktopVersion,
    forceUpdate: candidate.forceUpdate,
    releaseUrl: candidate.releaseUrl,
  };
}
