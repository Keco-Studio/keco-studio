import JSZip from 'jszip';
import { LevelDesignSceneV1Schema, type LevelDesignSceneV1, type LevelElement } from './scene';

const traversalColors = {
  neutral: '#aeb3bf',
  passable: '#58a878',
  blocked: '#d86060',
  conditional: '#d6a53b',
} as const;

const markerGlyphs = { spawn: 'S', player: 'P', npc: 'N', door: 'D', portal: '↗' } as const;

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character] ?? character);
}

function renderElement(element: LevelElement): string {
  if (element.kind === 'terrain') {
    const color = traversalColors[element.traversal];
    return `<rect data-element-kind="terrain" x="${element.x}" y="${element.y}" width="${element.width}" height="${element.height}" rx="3" fill="${color}" fill-opacity=".52" stroke="${color}" stroke-width="2"/>`;
  }
  if (element.kind === 'marker') {
    return `<g data-element-kind="marker" transform="translate(${element.x} ${element.y})"><rect x="-18" y="-28" width="36" height="56" rx="18" fill="#fff" stroke="#4c5260" stroke-width="2"/><text text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="700">${markerGlyphs[element.markerType]}</text><text y="43" text-anchor="middle" font-size="14">${escapeXml(element.name)}</text></g>`;
  }
  const leader = element.anchor
    ? `<line x1="${element.anchor.x}" y1="${element.anchor.y}" x2="${element.x}" y2="${element.y}" stroke="${element.color}" marker-end="url(#leader-arrow)"/>`
    : '';
  return `<g data-element-kind="label">${leader}<text x="${element.x}" y="${element.y}" fill="${element.color}" font-size="${element.fontSize}">${escapeXml(element.text)}</text></g>`;
}

export function renderSceneSvg(sceneInput: LevelDesignSceneV1, options: { includeGrid: boolean }): string {
  const scene = LevelDesignSceneV1Schema.parse(sceneInput);
  const grid = options.includeGrid && scene.grid.visible
    ? `<pattern id="level-grid" width="${scene.grid.size}" height="${scene.grid.size}" patternUnits="userSpaceOnUse"><path d="M ${scene.grid.size} 0 L 0 0 0 ${scene.grid.size}" fill="none" stroke="#dfe2e8" stroke-width="1"/></pattern>`
    : '';
  const gridRect = grid ? '<rect width="100%" height="100%" fill="url(#level-grid)"/>' : '';
  const elements = [...scene.elements]
    .filter((element) => scene.layers[element.layer].visible)
    .sort((left, right) => left.zIndex - right.zIndex || left.id.localeCompare(right.id))
    .map(renderElement)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.size.width}" height="${scene.size.height}" viewBox="0 0 ${scene.size.width} ${scene.size.height}"><defs>${grid}<marker id="leader-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#4c5260"/></marker></defs><rect width="100%" height="100%" fill="#fbfcfd"/>${gridRect}${elements}</svg>`;
}

export function sanitizeExportFilename(value: string): string {
  return value.trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'level-design';
}

export async function sceneToPng(scene: LevelDesignSceneV1): Promise<Blob> {
  const svg = renderSceneSvg(scene, { includeGrid: true });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not rasterize the level scene.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = scene.size.width;
    canvas.height = scene.size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas export is unavailable.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('PNG export failed.')),
      'image/png',
    ));
  } finally {
    URL.revokeObjectURL(url);
  }
}

type ExportPage = { name: string; scene: LevelDesignSceneV1 };

export async function exportAllPages(
  _draftName: string,
  pages: ExportPage[],
  rasterize: (scene: LevelDesignSceneV1) => Promise<Blob> = sceneToPng,
): Promise<Blob> {
  const zip = new JSZip();
  for (const [index, page] of pages.entries()) {
    const png = await rasterize(LevelDesignSceneV1Schema.parse(page.scene));
    const prefix = String(index + 1).padStart(2, '0');
    zip.file(`${prefix}-${sanitizeExportFilename(page.name)}.png`, png);
  }
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: 'application/zip' });
}
