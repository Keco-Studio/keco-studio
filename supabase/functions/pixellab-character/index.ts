import { bearerToken, jsonResponse, readJsonBody } from "./http.ts";
import { authorizeProject, authorizeServiceRequest, resolveCharacterReferences } from "./auth.ts";
import { negotiateCharacterReferences, PixelLabCharacterClient } from "./pixellab-client.ts";
import { createLifecycleDependencies, runCharacterLifecycle } from "./lifecycle.ts";
import {
  finalizePersistedCharacterAsset,
  persistValidatedCharacterAsset,
  releasePersistedCharacterAsset,
} from "./storage.ts";
import { animationResult, characterResult } from "./provider-response.ts";
import { downloadProviderOutput } from "./provider-output.ts";
import { PixelLabCharacterError, type CharacterAssetPlan } from "./types.ts";
import { recordEdgeAiUsage } from "../_shared/ai-usage.ts";

function safeUsageOperation(operation: string): string {
  return ["capabilities", "submit", "retry", "poll", "validate", "resolve_unknown"].includes(operation)
    ? operation
    : "unknown";
}

function trustedProviderJobId(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(value)
    ? value
    : undefined;
}

function storyboardImageInput(body: Record<string, unknown>) {
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const width = body.width;
  const height = body.height;
  const noBackground = body.noBackground;
  if (!description || description.length > 12_000
    || !Number.isInteger(width) || Number(width) < 16 || Number(width) > 2_048
    || !Number.isInteger(height) || Number(height) < 16 || Number(height) > 2_048
    || typeof noBackground !== "boolean") {
    throw new PixelLabCharacterError("pixellab_invalid_response", "Invalid Storyboard image request", 400);
  }
  return { description, width: Number(width), height: Number(height), noBackground };
}

async function handle(request: Request): Promise<Response> {
  const body = await readJsonBody(request);
  const operation = String(body.operation ?? "");
  if (operation === "storyboard_image") {
    const projectId = String(body.projectId ?? "");
    const actorUserId = String(body.actorUserId ?? "");
    const serviceClient = await authorizeProject(bearerToken(request), projectId, actorUserId);
    const client = new PixelLabCharacterClient(Deno.env.get("PIXELLAB_API_TOKEN") ?? "", fetch, undefined, {
      context: {
        actorUserId,
        projectId,
        feature: "storyboard",
        operation: "character_or_shot_image",
        correlationId: projectId,
      },
      recorder: (attempt) => recordEdgeAiUsage(serviceClient, attempt),
    });
    const image = await client.generateImage(storyboardImageInput(body));
    return jsonResponse({ image });
  }
  if (operation === "capabilities") {
    const projectId = String(body.projectId ?? "");
    const actorUserId = String(body.actorUserId ?? "");
    const serviceClient = await authorizeProject(bearerToken(request), projectId, actorUserId);
    const token = Deno.env.get("PIXELLAB_API_TOKEN") ?? "";
    const client = new PixelLabCharacterClient(token, fetch, undefined, {
      context: {
        actorUserId,
        projectId,
        feature: "pixellab_character",
        operation: "capabilities",
        correlationId: projectId,
      },
      recorder: (attempt) => recordEdgeAiUsage(serviceClient, attempt),
    });
    const semantic = body.kind === "animation" ? "animation" : "character";
    const capability = await client.discover(semantic);
    const plan = body.plan as CharacterAssetPlan | undefined;
    const references = plan ? await resolveCharacterReferences(serviceClient, projectId, plan) : [];
    const referenceCompatibility = semantic === "character"
      ? negotiateCharacterReferences(capability, references)
      : { status: "exact" as const, mappings: [] };
    if (referenceCompatibility.status === "unavailable") throw new PixelLabCharacterError("pixellab_capability_missing", "Required character reference capability is unavailable", 409);
    return jsonResponse({ ...capability, referenceCompatibility });
  }
  const authorized = await authorizeServiceRequest(request, body);
  const token = Deno.env.get("PIXELLAB_API_TOKEN") ?? "";
  const state = authorized.state as unknown as import("./types.ts").AuthorizedCharacterAttempt;
  const client = new PixelLabCharacterClient(token, fetch, undefined, {
    context: {
      actorUserId: authorized.actorUserId,
      projectId: state.projectId,
      feature: "pixellab_character",
      operation: safeUsageOperation(operation),
      correlationId: state.generationId,
      artifactId: state.assetId,
      jobId: trustedProviderJobId(state.providerJobId),
    },
    recorder: (attempt) => recordEdgeAiUsage(authorized.serviceClient, attempt),
  });
  const deps = createLifecycleDependencies(client, {
    transition: async (from, to, details = {}) => {
      const { error } = await authorized.serviceClient.rpc("transition_character_generation", {
        p_attempt_id: body.attemptId, p_expected_status: from, p_next_status: to,
        p_expected_attempt_count: Number(details.expectedAttemptCount ?? body.expectedAttemptCount ?? state.attemptCount),
        p_provider_operation: details.providerOperation ?? null, p_provider_transport: "mcp", p_provider_job_id: details.providerJobId ?? null,
        p_provider_schema_fingerprint: details.schemaFingerprint ?? null, p_last_error_code: details.lastErrorCode ?? null,
        p_storage_path: null, p_sha256: null, p_width: null, p_height: null, p_has_transparency: null,
        p_metadata: details.metadata ?? state.metadata,
      });
      if (error) throw new PixelLabCharacterError("pixellab_upstream", "Could not persist provider state");
    },
    validateAndPersist: async (current, provider) => {
      const plan = current.plan as CharacterAssetPlan;
      let output: { imageUrl: string | null; frameUrls: string[]; frameData: string[] } = { imageUrl: null, frameUrls: [], frameData: [] };
      let frameCount: number | undefined;
      if (plan.kind === "character") output.imageUrl = characterResult(provider, plan.facing === "front" ? "south" : plan.facing === "back" ? "north" : plan.facing === "left" ? "west" : "east")?.imageUrl ?? null;
      else {
        const direction = current.sourceFacing === "back" ? "north" : current.sourceFacing === "left" ? "west" : current.sourceFacing === "right" ? "east" : "south";
        const result = animationResult(provider, plan.name, direction);
        output = { imageUrl: result?.imageUrl ?? null, frameUrls: result?.frameUrls ?? [], frameData: result?.frameData ?? [] }; frameCount = result?.frameCount;
      }
      const bytes = await downloadProviderOutput(output);
      const validated = await persistValidatedCharacterAsset(authorized.serviceClient, current, bytes, plan.kind === "animation" ? { frameCount: plan.frameCount, frameWidth: plan.frameWidth, frameHeight: plan.frameHeight } : { alphaRequired: true });
      try {
        const ready = await authorized.serviceClient.rpc("transition_character_generation", {
          p_attempt_id: current.attemptId, p_expected_status: current.status, p_next_status: "ready", p_expected_attempt_count: current.attemptCount,
          p_provider_operation: null, p_provider_transport: "mcp", p_provider_job_id: null, p_provider_schema_fingerprint: null, p_last_error_code: null,
          p_storage_path: `${current.projectId}/${current.assetId}/${current.generationId}/${validated.sha256}.png`, p_sha256: validated.sha256,
          p_width: validated.width, p_height: validated.height, p_has_transparency: validated.hasTransparency,
          p_metadata: { ...current.metadata, providerCharacterId: current.sourceProviderCharacterId, frameCount },
        });
        const readyRow = Array.isArray(ready.data) ? ready.data[0] : ready.data;
        if (ready.error || !readyRow || readyRow.status !== "ready") throw new PixelLabCharacterError("pixellab_upstream", "Could not persist ready character state");
        await finalizePersistedCharacterAsset(authorized.serviceClient, current, validated);
        return { status: "ready" as const };
      } catch (error) {
        await releasePersistedCharacterAsset(authorized.serviceClient, current, validated);
        throw error;
      }
    },
  });
  const result = await runCharacterLifecycle({ operation: operation as never, expectedAttemptCount: typeof body.expectedAttemptCount === "number" ? body.expectedAttemptCount : undefined, acknowledgeDuplicateBilling: body.acknowledgeDuplicateBilling === true }, state, deps);
  return jsonResponse(result);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return jsonResponse({}, 204);
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  try { return await handle(request); } catch (error) {
    if (error instanceof PixelLabCharacterError) {
      // Keep provider diagnostics in function logs without exposing payloads or credentials.
      console.error("[pixellab-character] provider operation failed", { code: error.code, status: error.status });
      return jsonResponse({ error: error.message, code: error.code }, error.status);
    }
    console.error("[pixellab-character] failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return jsonResponse({ error: "PixelLab character operation failed", code: "pixellab_upstream" }, 502);
  }
});
