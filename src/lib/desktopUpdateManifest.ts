import { z } from 'zod';

const productVersion = z.string().regex(/^\d+\.\d+\.\d+$/);
const commit = z.string().regex(/^[0-9a-f]{40}$/);

export const desktopReleaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  productVersion,
  releaseId: z.string().uuid(),
  webCommit: commit,
  desktopCommit: commit,
  desktopProtocolVersion: z.number().int().positive(),
  releaseUrl: z.string().url().startsWith('https://github.com/Keco-Studio/keco-desktop/releases/tag/'),
  assets: z.array(z.object({
    name: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    size: z.number().int().positive(),
    url: z.string().url(),
  }).strict()),
}).strict();

export type DesktopReleaseManifest = z.infer<typeof desktopReleaseManifestSchema>;

export function parseDesktopReleaseManifest(value: unknown): DesktopReleaseManifest {
  return desktopReleaseManifestSchema.parse(value);
}

export function compareProductVersions(left: string, right: string): -1 | 0 | 1 {
  const parse = (value: string) => {
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Invalid product version');
    return value.split('.').map(Number);
  };
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] < b[index]) return -1;
    if (a[index] > b[index]) return 1;
  }
  return 0;
}
