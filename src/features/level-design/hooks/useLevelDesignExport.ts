'use client';

import { useCallback, useState } from 'react';
import type { LevelDesignSceneV1 } from '../model/scene';
import { exportAllPages, sanitizeExportFilename, sceneToPng } from '../model/exportScene';

type ExportPage = { name: string; scene: LevelDesignSceneV1 };

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function useLevelDesignExport(input: {
  draftName: string;
  currentPage: ExportPage | null;
  pages: ExportPage[];
  flush: () => Promise<boolean>;
}) {
  const [status, setStatus] = useState<'idle' | 'exporting' | 'complete' | 'failed'>('idle');

  const run = useCallback(async (all: boolean) => {
    if (!input.currentPage) return;
    setStatus('exporting');
    try {
      if (!(await input.flush())) throw new Error('Save before export failed.');
      if (all) {
        const zip = await exportAllPages(input.draftName, input.pages);
        downloadBlob(zip, `${sanitizeExportFilename(input.draftName)}.zip`);
      } else {
        const png = await sceneToPng(input.currentPage.scene);
        downloadBlob(png, `${sanitizeExportFilename(input.currentPage.name)}.png`);
      }
      setStatus('complete');
    } catch {
      setStatus('failed');
    }
  }, [input]);

  return {
    status,
    exportCurrent: () => run(false),
    exportAll: () => run(true),
  };
}
