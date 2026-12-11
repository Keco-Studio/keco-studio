'use client';

import { useCallback, useState } from 'react';
import { saveBlob } from '@/lib/desktopRuntime';
import type { LevelDesignSceneV1 } from '../model/scene';
import { exportAllPages, sanitizeExportFilename, sceneToPng } from '../model/exportScene';

type ExportPage = { name: string; scene: LevelDesignSceneV1 };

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
        await saveBlob(zip, `${sanitizeExportFilename(input.draftName)}.zip`, zip.type);
      } else {
        const png = await sceneToPng(input.currentPage.scene);
        await saveBlob(png, `${sanitizeExportFilename(input.currentPage.name)}.png`, png.type);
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
