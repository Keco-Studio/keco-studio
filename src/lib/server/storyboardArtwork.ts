import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { completeLlm } from '@/lib/agent/llm-client';
import { getSupabaseServiceRoleClient } from '@/lib/server/supabaseServiceRole';
import { StoryboardImageGenerationError, type StoryboardImageErrorCode } from './storyboardImageErrors';
import {
  storyboardCharacterProfileInput,
  storyboardCharacterProfilePrompt,
  storyboardCharacterReferencePrompt,
  storyboardShotArtworkPrompt,
} from '@/lib/storyboard-system/prompts';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';

export type GeneratedStoryboardImage = {
  bytes: Buffer;
  mimeType: 'image/png';
  width: number;
  height: number;
};

const generatedProfilesSchema = z.object({
  characters: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    appearance: z.string().trim().min(1).max(4000),
  })).max(64),
});

const llmOptions = (signal: AbortSignal) => ({
  signal,
  maxCompletionTokens: 3000,
  ...(new URL(process.env.LLM_API_URL || 'https://api.deepseek.com').hostname === 'api.deepseek.com'
    ? { thinking: 'disabled' as const }
    : {}),
});

function stableCharacterId(name: string) {
  return `character-${createHash('sha256').update(name).digest('hex').slice(0, 16)}`;
}

async function imageGenerationError(error: unknown): Promise<StoryboardImageGenerationError> {
  const details = error && typeof error === 'object' ? error as { context?: unknown; name?: unknown } : null;
  const response = details?.context instanceof Response ? details.context : null;
  const payload = response ? await response.clone().json().catch(() => null) : null;
  const providerCode = typeof payload?.code === 'string' ? payload.code : '';
  const providerErrors: Record<string, StoryboardImageErrorCode> = {
    pixellab_not_configured: 'IMAGE_PROVIDER_NOT_CONFIGURED',
    pixellab_authentication_failed: 'IMAGE_PROVIDER_NOT_CONFIGURED',
    pixellab_quota_exceeded: 'IMAGE_PROVIDER_QUOTA_EXCEEDED',
    pixellab_rate_limited: 'IMAGE_PROVIDER_RATE_LIMITED',
    authorization_failed: 'IMAGE_GENERATION_FORBIDDEN',
  };
  if (Object.hasOwn(providerErrors, providerCode)) {
    return new StoryboardImageGenerationError(providerErrors[providerCode]);
  }
  if (response?.status === 503 || response?.status === 404
    || details?.name === 'FunctionsFetchError' || details?.name === 'FunctionsRelayError') {
    return new StoryboardImageGenerationError('IMAGE_SERVICE_UNAVAILABLE');
  }
  return new StoryboardImageGenerationError('IMAGE_GENERATION_FAILED');
}

async function pixelImage(
  description: string,
  size: { width: number; height: number },
  scope: { projectId: string; actorUserId: string },
  signal: AbortSignal,
): Promise<GeneratedStoryboardImage> {
  if (signal.aborted) throw new DOMException('Generation aborted', 'AbortError');
  const { data, error } = await getSupabaseServiceRoleClient().functions.invoke('pixellab-character', {
    body: {
      operation: 'storyboard_image',
      projectId: scope.projectId,
      actorUserId: scope.actorUserId,
      description,
      width: size.width,
      height: size.height,
      noBackground: size.width < 100,
    },
  });
  if (error) throw await imageGenerationError(error);
  const payload = data as { image?: { base64?: unknown } } | null;
  const base64 = typeof payload?.image?.base64 === 'string'
    ? payload.image.base64.replace(/^data:image\/png;base64,/, '')
    : '';
  if (!base64?.startsWith('iVBORw0KGgo') || base64.length > 1_499_900) {
    throw new Error('PixelLab returned an invalid PNG');
  }
  return {
    bytes: Buffer.from(base64, 'base64'),
    mimeType: 'image/png',
    width: size.width,
    height: size.height,
  };
}

export async function generateCharacterProfiles(
  content: StoryboardContent,
  brief: string,
  signal: AbortSignal,
): Promise<StoryboardContent['characters']> {
  const result = await completeLlm([
    { role: 'system', content: storyboardCharacterProfilePrompt },
    { role: 'user', content: storyboardCharacterProfileInput(content, brief) },
  ], llmOptions(signal));
  const parsed = generatedProfilesSchema.parse(
    JSON.parse(result.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')),
  );
  const existingByName = new Map(content.characters.map((item) => [item.name, item]));
  return parsed.characters.map((profile) => {
    const existing = existingByName.get(profile.name);
    return {
      id: existing?.id ?? stableCharacterId(profile.name),
      name: profile.name,
      appearance: profile.appearance,
      ...(existing?.reference && existing.appearance === profile.appearance
        ? { reference: existing.reference }
        : {}),
    };
  });
}

export async function generateCharacterReference(
  content: StoryboardContent,
  characterId: string,
  scope: { projectId: string; actorUserId: string },
  signal: AbortSignal,
) {
  return pixelImage(
    storyboardCharacterReferencePrompt(content, characterId),
    { width: 48, height: 80 },
    scope,
    signal,
  );
}

export async function generateShotArtwork(
  content: StoryboardContent,
  shotId: string,
  brief: string,
  scope: { projectId: string; actorUserId: string },
  signal: AbortSignal,
) {
  const shot = content.shots.find((item) => item.id === shotId);
  if (!shot) throw new Error('Shot not found');
  const visibleCharacterIds = content.characters
    .filter((character) => character.name === shot.speaker)
    .map((character) => character.id);
  return {
    image: await pixelImage(
      storyboardShotArtworkPrompt(content, shot, brief),
      { width: 192, height: 112 },
      scope,
      signal,
    ),
    visibleCharacterIds,
  };
}
