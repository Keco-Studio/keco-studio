import 'server-only';

import { z } from 'zod';

import { parseStableVersion } from '../../scripts/product-release/model';

export type BuildInfo = Readonly<{
  schemaVersion: 1;
  productVersion: string;
  webCommit: string;
  desktopProtocolVersion: number;
  releaseId: string;
}>;

const productionIdentitySchema = z.object({
  productVersion: z.string().min(1),
  webCommit: z.string().regex(/^[0-9a-f]{40}$/),
  desktopProtocolVersion: z.string().regex(/^[1-9]\d*$/).transform(Number).refine(Number.isSafeInteger),
  releaseId: z.string().uuid(),
}).strict();

const developmentIdentity: BuildInfo = {
  schemaVersion: 1,
  productVersion: 'development',
  webCommit: 'development',
  desktopProtocolVersion: 0,
  releaseId: 'development',
};

export function readBuildInfo(environment: NodeJS.ProcessEnv = process.env): BuildInfo {
  if (environment.NODE_ENV !== 'production') return developmentIdentity;

  const identity = productionIdentitySchema.parse({
    productVersion: environment.KECO_PRODUCT_VERSION,
    webCommit: environment.KECO_WEB_COMMIT,
    desktopProtocolVersion: environment.KECO_DESKTOP_PROTOCOL_VERSION,
    releaseId: environment.KECO_RELEASE_ID,
  });
  const productVersion = parseStableVersion(identity.productVersion).value;
  return {
    schemaVersion: 1,
    productVersion,
    webCommit: identity.webCommit,
    desktopProtocolVersion: identity.desktopProtocolVersion,
    releaseId: identity.releaseId,
  };
}
