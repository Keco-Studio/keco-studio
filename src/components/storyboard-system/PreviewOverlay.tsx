'use client';

import { useEffect, useMemo, useState } from 'react';
import { renderStoryboardHtml } from '@/lib/storyboard-system/exportHtml';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './StoryboardEditor.module.css';

export function PreviewOverlay({ storyboardId, content, shotId, onClose }: {
  storyboardId: string;
  content: StoryboardContent;
  shotId?: string;
  onClose: () => void;
}) {
  const previewContent = useMemo(() => shotId
    ? { ...content, shots: content.shots.filter((shot) => shot.id === shotId).map((shot) => ({ ...shot, branches: [] })) }
    : content, [content, shotId]);
  const fallbackHtml = useMemo(() => renderStoryboardHtml(previewContent), [previewContent]);
  const [exportedHtml, setExportedHtml] = useState<string | null>(null);
  useEffect(() => {
    if (shotId) return;
    let cancelled = false;
    void fetch(`/api/storyboards/${storyboardId}/export`)
      .then((response) => response.ok ? response.text() : Promise.reject())
      .then((next) => { if (!cancelled) setExportedHtml(next); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [previewContent, shotId, storyboardId]);
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Storyboard preview">
      <div className={styles.overlayTop}>
        <div><span>{shotId ? 'Quick preview' : 'Full preview'}</span><strong>{content.name}</strong></div>
        <button type="button" aria-label="Close preview" onClick={onClose}>Close</button>
      </div>
      <iframe title="Playable Storyboard" sandbox="allow-scripts" srcDoc={shotId ? fallbackHtml : exportedHtml ?? fallbackHtml} />
    </div>
  );
}
