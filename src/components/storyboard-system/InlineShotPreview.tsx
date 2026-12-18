'use client';

import { useEffect, useState } from 'react';
import styles from './StoryboardEditor.module.css';

export function InlineShotPreview({ storyboardId, shotId, revision }: {
  storyboardId: string;
  shotId: string;
  revision: number;
}) {
  const requestKey = `${storyboardId}:${shotId}:${revision}`;
  const [preview, setPreview] = useState({ requestKey: '', html: '', error: '' });
  const [replayKey, setReplayKey] = useState(0);
  const loading = preview.requestKey !== requestKey;
  const html = loading ? '' : preview.html;
  const error = loading ? '' : preview.error;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/storyboards/${storyboardId}/export?shotId=${encodeURIComponent(shotId)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.text() : Promise.reject(new Error('Preview unavailable')))
      .then((nextHtml) => {
        setPreview({ requestKey, html: nextHtml, error: '' });
        setReplayKey((key) => key + 1);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setPreview({
            requestKey,
            html: '',
            error: reason instanceof Error ? reason.message : 'Preview unavailable',
          });
        }
      });
    return () => controller.abort();
  }, [requestKey, shotId, storyboardId]);

  return (
    <section className={styles.inlinePreview} aria-labelledby="live-shot-preview-title">
      <header className={styles.inlinePreviewHeader}>
        <div>
          <span>HTML performance preview</span>
          <h3 id="live-shot-preview-title">Live shot preview</h3>
        </div>
        <button
          type="button"
          aria-label="Replay shot preview"
          disabled={!html || loading}
          onClick={() => setReplayKey((key) => key + 1)}
        >
          Replay
        </button>
      </header>
      <div className={styles.previewStage} aria-busy={loading}>
        {loading ? <p role="status">Loading saved shot…</p> : null}
        {error ? <p role="alert">{error}. Save the shot and try again.</p> : null}
        {html ? (
          <iframe
            key={`${shotId}-${revision}-${replayKey}`}
            title="Current shot preview"
            sandbox="allow-scripts"
            srcDoc={html}
          />
        ) : null}
      </div>
    </section>
  );
}
