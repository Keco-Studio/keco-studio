import { z } from 'zod';

const stableVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const commitPattern = /^[0-9a-f]{40}$/;

export type ProductVersion = Readonly<{
  major: number;
  minor: number;
  patch: number;
  value: string;
}>;

export const releaseStatuses = ['reserved', 'desktop_ready', 'published', 'failed'] as const;
export type ReleaseStatus = (typeof releaseStatuses)[number];

const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.enum(releaseStatuses),
  productVersion: z.string().regex(stableVersionPattern, 'productVersion must be stable SemVer'),
  releaseId: z.string().uuid(),
  webCommit: z.string().regex(commitPattern),
  desktopCommit: z.string().regex(commitPattern),
  desktopProtocolVersion: z.number().int().positive(),
  createdAt: z.string().datetime(),
  publishedAt: z.string().datetime().nullable(),
}).strict().superRefine((value, context) => {
  if (value.status === 'published' && value.publishedAt === null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['publishedAt'], message: 'published release requires publishedAt' });
  }
  if (value.status !== 'published' && value.publishedAt !== null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['publishedAt'], message: 'unpublished release cannot have publishedAt' });
  }
});

export type ProductReleaseManifest = z.infer<typeof manifestSchema>;

export function parseStableVersion(value: string): ProductVersion {
  const match = stableVersionPattern.exec(value);
  if (!match) {
    throw new Error(`Product version must be stable SemVer: ${value}`);
  }

  const [major, minor, patch] = match.slice(1).map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger)) {
    throw new Error(`Product version must be stable SemVer with safe integer components: ${value}`);
  }

  return { major, minor, patch, value };
}

export function parseStableReleaseTag(tag: string): ProductVersion {
  if (!tag.startsWith('v')) throw new Error(`Release tag must start with v: ${tag}`);
  return parseStableVersion(tag.slice(1));
}

export function compareStableVersions(left: string, right: string): -1 | 0 | 1 {
  const a = parseStableVersion(left);
  const b = parseStableVersion(right);
  for (const field of ['major', 'minor', 'patch'] as const) {
    if (a[field] < b[field]) return -1;
    if (a[field] > b[field]) return 1;
  }
  return 0;
}

export function parseProductReleaseManifest(value: unknown): ProductReleaseManifest {
  return manifestSchema.parse(value);
}

const allowedTransitions: Readonly<Record<ReleaseStatus, readonly ReleaseStatus[]>> = {
  reserved: ['desktop_ready', 'failed'],
  desktop_ready: ['published', 'failed'],
  published: [],
  failed: ['reserved'],
};

export function transitionProductReleaseManifest(
  manifest: ProductReleaseManifest,
  nextStatus: ReleaseStatus,
  transitionedAt: string,
): ProductReleaseManifest {
  if (!allowedTransitions[manifest.status].includes(nextStatus)) {
    throw new Error(`Invalid product release transition: ${manifest.status} -> ${nextStatus}`);
  }

  return parseProductReleaseManifest({
    ...manifest,
    status: nextStatus,
    publishedAt: nextStatus === 'published' ? transitionedAt : null,
  });
}
