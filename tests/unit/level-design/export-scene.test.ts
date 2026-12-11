/** @jest-environment jsdom */

import JSZip from 'jszip';
import {
  exportAllPages,
  renderSceneSvg,
  sanitizeExportFilename,
} from '@/features/level-design/model/exportScene';
import { createEmptyLevelDesignScene, type LevelDesignSceneV1 } from '@/features/level-design/model/scene';

const scene: LevelDesignSceneV1 = {
  ...createEmptyLevelDesignScene(),
  elements: [
    { id: '00000000-0000-4000-8000-000000000001', kind: 'terrain', layer: 'terrain', x: 32, y: 32, zIndex: 0, width: 96, height: 64, traversal: 'blocked', notes: '' },
    { id: '00000000-0000-4000-8000-000000000002', kind: 'marker', layer: 'markers', x: 160, y: 96, zIndex: 1, markerType: 'npc', name: 'NPC <Kobayashi>', notes: '' },
    { id: '00000000-0000-4000-8000-000000000003', kind: 'label', layer: 'markers', x: 200, y: 160, zIndex: 2, text: 'Find & open', fontSize: 18, color: '#20212b', anchor: { x: 160, y: 96 } },
  ],
};

describe('Level Design export', () => {
  it('serializes visible editor content as escaped standalone SVG', () => {
    const svg = renderSceneSvg(scene, { includeGrid: true });

    expect(svg).toContain('<svg');
    expect(svg).toContain('data-element-kind="terrain"');
    expect(svg).toContain('NPC &lt;Kobayashi&gt;');
    expect(svg).toContain('Find &amp; open');
    expect(svg).toContain('marker-end="url(#leader-arrow)"');
  });

  it('omits elements on hidden layers and creates ordered ZIP filenames', async () => {
    const hidden = { ...scene, layers: { ...scene.layers, markers: { visible: false, locked: false } } };
    expect(renderSceneSvg(hidden, { includeGrid: false })).not.toContain('NPC');

    const blob = await exportAllPages('Harbor / Draft', [
      { name: 'Level 1', scene },
      { name: 'Boss: Room', scene },
    ], async () => new Blob(['png'], { type: 'image/png' }));
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const zip = await JSZip.loadAsync(bytes);

    expect(Object.keys(zip.files)).toEqual(['01-Level-1.png', '02-Boss-Room.png']);
    expect(sanitizeExportFilename('Harbor / Draft')).toBe('Harbor-Draft');
  });
});
