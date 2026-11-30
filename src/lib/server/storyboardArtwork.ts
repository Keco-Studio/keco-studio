import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { completeLlm } from '@/lib/agent/llm-client';
import { outboundFetch } from '@/lib/agent/outbound-http';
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

async function pixelImage(
  description: string,
  size: { width: number; height: number },
  signal: AbortSignal,
): Promise<GeneratedStoryboardImage> {
  const token = process.env.PIXELLAB_API_TOKEN ?? process.env.PIXELLAB_API_KEY;
  if (!token) throw new Error('Configure PixelLab to generate Storyboard artwork');
  const response = await outboundFetch('https://api.pixellab.ai/v1/generate-image-pixflux', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description,
      image_size: size,
      no_background: size.width < 100,
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`PixelLab returned HTTP ${response.status}`);
  }
  const payload = await response.json() as { image?: { base64?: string } };
  const base64 = payload.image?.base64?.replace(/^data:image\/png;base64,/, '');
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
  signal: AbortSignal,
) {
  return pixelImage(
    storyboardCharacterReferencePrompt(content, characterId),
    { width: 48, height: 80 },
    signal,
  );
}

export async function generateShotArtwork(
  content: StoryboardContent,
  shotId: string,
  brief: string,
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
      signal,
    ),
    visibleCharacterIds,
  };
}
