import { assertEquals, assertRejects } from "@std/assert";
import {
  characterArguments,
  animationArguments,
  negotiateCharacterReferences,
  PixelLabCharacterClient,
} from "./pixellab-client.ts";
import {
  animationResult,
  providerAnimationJobId,
  characterResult,
  providerCharacterId,
  providerResponseDiagnostics,
  providerStatus,
} from "./provider-response.ts";
import { PixelLabCharacterError } from "./types.ts";

const tool = (name: string, properties: Record<string, unknown>, required: string[]) => ({
  name,
  inputSchema: { type: "object", additionalProperties: false, properties, required },
});

function mcpResponse(result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: "test", result }), {
    headers: { "content-type": "application/json" },
  });
}

Deno.test("generates a bounded Storyboard image through PixelLab PixFlux", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = new PixelLabCharacterClient("token", async (url, init) => {
    requests.push({ url: String(url), init });
    return Response.json({ image: { base64: "iVBORw0KGgoAAA==" } });
  });
  const candidate = client as unknown as {
    generateImage?: (input: {
      description: string;
      width: number;
      height: number;
      noBackground: boolean;
    }) => Promise<{ base64: string }>;
  };

  assertEquals(typeof candidate.generateImage, "function");
  const result = await candidate.generateImage!({
    description: "A courier in a blue raincoat",
    width: 48,
    height: 80,
    noBackground: true,
  });

  assertEquals(result, { base64: "iVBORw0KGgoAAA==" });
  assertEquals(requests.length, 1);
  assertEquals(requests[0].url, "https://api.pixellab.ai/v1/generate-image-pixflux");
  assertEquals(requests[0].init?.method, "POST");
  assertEquals(requests[0].init?.headers, {
    authorization: "Bearer token",
    "content-type": "application/json",
  });
  assertEquals(JSON.parse(String(requests[0].init?.body)), {
    description: "A courier in a blue raincoat",
    image_size: { width: 48, height: 80 },
    no_background: true,
  });
});

Deno.test("discovers exact character and V3 animation tools with get_character polling", async () => {
  const tools = [
    tool("create_character", {
      description: { type: "string" }, mode: { type: "string", enum: ["standard", "pro", "v3"] },
      size: { anyOf: [{ type: "integer" }, { type: "null" }] }, view: { type: "string" },
    }, ["description"]),
    tool("animate_character", {
      character_id: { type: "string" }, action_description: { anyOf: [{ type: "string" }, { type: "null" }] },
      animation_name: { anyOf: [{ type: "string" }, { type: "null" }] }, directions: { anyOf: [{ type: "array" }, { type: "null" }] },
      mode: { anyOf: [{ type: "string", enum: ["template", "v3", "pro"] }, { type: "null" }] },
      frame_count: { type: "integer", minimum: 4, maximum: 16 }, keep_first_frame: { type: "boolean" },
    }, ["character_id"]),
    tool("get_character", { character_id: { type: "string" }, include_preview: { type: "boolean" } }, ["character_id"]),
  ];
  const client = new PixelLabCharacterClient("token", async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assertEquals(body.method, "tools/list");
    return mcpResponse({ tools });
  });

  const character = await client.discover("character");
  const animation = await client.discover("animation");

  assertEquals({ operation: character.operation, poll: character.pollOperation }, {
    operation: "create_character", poll: "get_character",
  });
  assertEquals({ operation: animation.operation, poll: animation.pollOperation }, {
    operation: "animate_character", poll: "get_character",
  });
  assertEquals(character.schemaFingerprint.length, 64);
  assertEquals(animation.schemaFingerprint.length, 64);
});

Deno.test("rejects stale or incompatible live animation schemas", async () => {
  const tools = [
    tool("animate_with_text", { prompt: { type: "string" } }, ["prompt"]),
    tool("get_character", { character_id: { type: "string" } }, ["character_id"]),
  ];
  const client = new PixelLabCharacterClient("token", async () => mcpResponse({ tools }));

  const error = await assertRejects(() => client.discover("animation"), PixelLabCharacterError);
  assertEquals(error.code, "pixellab_capability_missing");
});

Deno.test("retries transient capability discovery failures before submitting", async () => {
  const tools = [
    tool("create_character", { description: { type: "string" }, mode: { type: "string" } }, ["description"]),
    tool("get_character", { character_id: { type: "string" } }, ["character_id"]),
  ];
  let calls = 0;
  const client = new PixelLabCharacterClient("token", async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("temporary network failure");
    return mcpResponse({ tools });
  });

  const capability = await client.discover("character");
  assertEquals(capability.operation, "create_character");
  assertEquals(calls, 2);
});

Deno.test("maps provider authentication HTTP failures separately from outages", async () => {
  const client = new PixelLabCharacterClient("token", async () => new Response("unauthorized", { status: 401 }));
  const error = await assertRejects(() => client.listTools(), PixelLabCharacterError);
  assertEquals(error.code, "pixellab_not_configured");
});

Deno.test("accepts PixelLab's human-readable id response for character creation", async () => {
  const client = new PixelLabCharacterClient("token", async () => mcpResponse({
    content: [{ type: "text", text: "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44\nstatus: processing" }],
  }));

  assertEquals(await client.callTool("create_character", { description: "Scout" }), {
    content: [{ type: "text", text: "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44\nstatus: processing" }],
  });
});

Deno.test("retries transient background-job failures with backoff", async () => {
  let calls = 0;
  const delays: number[] = [];
  const client = new PixelLabCharacterClient("token", async () => {
    calls += 1;
    if (calls === 1) return new Response("temporarily unavailable", { status: 503 });
    return new Response(JSON.stringify({ id: "job", status: "completed" }), { status: 200 });
  }, async (ms) => { delays.push(ms); });

  assertEquals(await client.getBackgroundJob("job"), { id: "job", status: "completed" });
  assertEquals(calls, 2);
  assertEquals(delays, [250]);
});

Deno.test("maps Keco plans to pro character and single-direction V3 animation arguments", () => {
  assertEquals(characterArguments({
    schemaVersion: 1, kind: "character", name: "Scout", description: "A forest scout",
    perspective: "topdown", facing: "front", width: 96, height: 96, transparent: true,
  }), {
    description: "A forest scout", name: "Scout", mode: "pro", size: 96, view: "high top-down",
  });
  assertEquals(animationArguments({
    schemaVersion: 1, kind: "animation", name: "walk_left",
    sourceCharacterAssetId: "11111111-1111-4111-8111-111111111111",
    sourceCharacterSha256: "a".repeat(64), motionDescription: "Walk steadily",
    frameWidth: 96, frameHeight: 96, frameCount: 6, fps: 10, loop: true,
  }, "provider-character", "left"), {
    character_id: "provider-character", action_description: "Walk steadily",
    animation_name: "walk_left", directions: ["west"], mode: "v3",
    frame_count: 6, keep_first_frame: false,
  });
});

Deno.test("negotiates exact, fallback, and unavailable character references from the live schema", () => {
  const base = {
    semantic: "character" as const, operation: "create_character" as const,
    pollOperation: "get_character" as const, schemaFingerprint: "a".repeat(64),
    pollSchemaFingerprint: "b".repeat(64), pollInputSchema: {},
  };
  const refs = [{ assetId: "asset-1", sha256: "c".repeat(64), role: "style" as const, required: true, usage: "Match palette.", imageUrl: "https://signed.test/a.png" }];
  const exactCapability = { ...base, inputSchema: { type: "object", properties: { style_reference: { type: "string" } } } };
  assertEquals(negotiateCharacterReferences(exactCapability, refs).status, "exact");
  assertEquals(characterArguments({ schemaVersion: 2, kind: "character", name: "Scout", description: "Scout", perspective: "topdown", facing: "front", width: 96, height: 96, transparent: true, references: refs.map(({ imageUrl: _, ...reference }) => reference) }, exactCapability, refs).style_reference, refs[0].imageUrl);
  const noReferencesCapability = { ...base, inputSchema: { type: "object", properties: { description: { type: "string" } } } };
  assertEquals(negotiateCharacterReferences(noReferencesCapability, [{ ...refs[0], required: false }]).status, "fallback");
  assertEquals(negotiateCharacterReferences(noReferencesCapability, refs).status, "unavailable");
  const genericReferenceCapability = { ...base, inputSchema: { type: "object", properties: { reference_image: { type: "string" } } } };
  assertEquals(negotiateCharacterReferences(genericReferenceCapability, refs).status, "unavailable");
  const incompatibleStyleCapability = { ...base, inputSchema: { type: "object", properties: { style_reference: { type: "object" } } } };
  assertEquals(negotiateCharacterReferences(incompatibleStyleCapability, refs).status, "unavailable");
});

Deno.test("preserves every textual fallback within the provider description bound", () => {
  const capability = {
    semantic: "character" as const, operation: "create_character" as const,
    pollOperation: "get_character" as const, schemaFingerprint: "a".repeat(64),
    pollSchemaFingerprint: "b".repeat(64), pollInputSchema: {},
    inputSchema: { type: "object", properties: { description: { type: "string" } } },
  };
  const reference = { assetId: "asset-1", sha256: "c".repeat(64), role: "style" as const, required: false, usage: "Keep the exact cool palette.", imageUrl: "https://signed.test/a.png" };
  const args = characterArguments({
    schemaVersion: 2, kind: "character", name: "Scout", description: "x".repeat(2_000),
    perspective: "topdown", facing: "front", width: 96, height: 96, transparent: true,
    references: [{ assetId: reference.assetId, sha256: reference.sha256, role: reference.role, required: false, usage: reference.usage }],
  }, capability, [reference]);
  assertEquals(String(args.description).length, 2_000);
  assertEquals(String(args.description).endsWith(`Reference direction (style): ${reference.usage}`), true);
});

Deno.test("parses character IDs, completed rotations, and animation sheets without exposing raw payloads", () => {
  assertEquals(providerCharacterId({ structuredContent: { character_id: "provider-character" } }), "provider-character");
  const completed = {
    structuredContent: {
      status: "completed",
      character_id: "provider-character",
      rotations: [{ direction: "south", image_url: "https://cdn.example.test/south.png" }],
      animations: [{
        display_name: "walk_left", group_id: "animation-group",
        directions: [{ direction: "west", status: "completed", spritesheet_url: "https://cdn.example.test/walk.png", frame_count: 6 }],
      }],
    },
  };
  assertEquals(providerStatus(completed), "completed");
  assertEquals(characterResult(completed, "south"), {
    characterId: "provider-character", imageUrl: "https://cdn.example.test/south.png",
  });
  assertEquals(animationResult(completed, "walk_left", "west"), {
    characterId: "provider-character", animationGroupId: "animation-group",
    imageUrl: "https://cdn.example.test/walk.png", frameUrls: [], frameData: [], frameCount: 6, status: "completed",
  });
});

Deno.test("extracts the first PixelLab background job from an animation submission", () => {
  const result = { structuredContent: { background_job_ids: ["acaee1a2-8cd8-4e56-89c8-3dca32b60dbd"] } };
  assertEquals(providerAnimationJobId(result), "acaee1a2-8cd8-4e56-89c8-3dca32b60dbd");
});

Deno.test("extracts a background job id from quoted MCP text arrays", () => {
  const result = {
    content: [{
      type: "text",
      text: "background_job_ids: [\"acaee1a2-8cd8-4e56-89c8-3dca32b60dbd\"]",
    }],
  };
  assertEquals(providerAnimationJobId(result), "acaee1a2-8cd8-4e56-89c8-3dca32b60dbd");
});

Deno.test("extracts an animation job id from an unlabeled MCP submission id", () => {
  const result = {
    content: [{
      type: "text",
      text: "Animation request accepted\nacaee1a2-8cd8-4e56-89c8-3dca32b60dbd",
    }],
  };
  assertEquals(providerAnimationJobId(result), "acaee1a2-8cd8-4e56-89c8-3dca32b60dbd");
});

Deno.test("does not use the source character id as an unlabeled animation job id", () => {
  const sourceCharacterId = "1cda5f96-24e7-449f-9340-da93ac9225d5";
  const animationJobId = "acaee1a2-8cd8-4e56-89c8-3dca32b60dbd";
  const result = {
    structuredContent: {
      character_id: sourceCharacterId,
      message: `Animation request accepted ${animationJobId}`,
    },
  };
  assertEquals(providerAnimationJobId(result, sourceCharacterId), animationJobId);
});

Deno.test("parses JSON embedded in MCP text content", () => {
  const result = {
    content: [{ type: "text", text: JSON.stringify({
      status: "completed", character_id: "provider-character",
      rotations: [{ direction: "south", image_url: "https://cdn.example.test/south.png" }],
    }) }],
  };
  assertEquals(providerStatus(result), "completed");
  assertEquals(characterResult(result, "south"), {
    characterId: "provider-character", imageUrl: "https://cdn.example.test/south.png",
  });
});

Deno.test("parses PixelLab's human-readable create response from MCP text", () => {
  const result = {
    content: [{ type: "text", text: "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44\nstatus: processing (~2-3 minutes)" }],
    isError: false,
  };
  assertEquals(providerCharacterId(result), "2ba78163-4be1-4e3f-8433-b2df9dddbb44");
  assertEquals(providerStatus(result), "processing");
});

Deno.test("parses PixelLab completed rotations from human-readable MCP text", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "rotations:",
      "  south: https://cdn.example.test/south.png?t=1",
      "  west: https://cdn.example.test/west.png?t=1",
    ].join("\n") }],
  };
  assertEquals(providerStatus(result), "completed");
  assertEquals(characterResult(result, "south"), {
    characterId: "2ba78163-4be1-4e3f-8433-b2df9dddbb44",
    imageUrl: "https://cdn.example.test/south.png?t=1",
  });
});

Deno.test("parses nested human-readable animation directions and spritesheets", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  name: walk",
      "  directions:",
      "    south:",
      "      spritesheet: https://cdn.example.test/south.png",
      "    east:",
      "      spritesheet: https://cdn.example.test/east.png",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south"), {
    characterId: "2ba78163-4be1-4e3f-8433-b2df9dddbb44",
    animationGroupId: null,
    imageUrl: "https://cdn.example.test/south.png",
    frameUrls: [],
    frameData: [],
    frameCount: 0,
    status: "completed",
  });
});

Deno.test("parses direction values before a later spritesheet URL", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  name: walk",
      "  group:",
      "    direction: south",
      "    spritesheet: https://cdn.example.test/south.png",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
});

Deno.test("parses direction metadata that follows a spritesheet URL", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  name: walk",
      "  group:",
      "    spritesheet: https://cdn.example.test/south.png",
      "    direction: south",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
});

Deno.test("parses standalone direction labels before a spritesheet URL", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  name: walk",
      "  south",
      "  spritesheet: https://cdn.example.test/south.png",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
});

Deno.test("parses bare spritesheet URL lines under a direction heading", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  walk:",
      "    south:",
      "      https://cdn.example.test/south.png",
      "    east:",
      "      https://cdn.example.test/east.png",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
  assertEquals(animationResult(result, "walk", "east")?.imageUrl, "https://cdn.example.test/east.png");
});

Deno.test("preserves direction context for multiline text under directional keys", () => {
  const result = {
    structuredContent: {
      status: "completed",
      character_id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      animations: [{
        name: "walk",
        directions: {
          south: "spritesheet: https://cdn.example.test/south.png",
          east: "spritesheet: https://cdn.example.test/east.png",
        },
      }],
    },
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
  assertEquals(animationResult(result, "walk", "east")?.imageUrl, "https://cdn.example.test/east.png");
});

Deno.test("selects the animation spritesheet over character rotation stills", () => {
  // Mirrors the live get_character text layout captured in provider
  // diagnostics: character rotations come first as direction-labelled URLs,
  // then a flat animations section carries the actual spritesheet.
  const result = {
    content: [{ type: "text", text: [
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "name: Cat",
      "status: completed",
      "rotations:",
      "  south: https://cdn.example.test/rot-south.png",
      "  east: https://cdn.example.test/rot-east.png",
      "  north: https://cdn.example.test/rot-north.png",
      "  west: https://cdn.example.test/rot-west.png",
      "animations: 1 animation(s)",
      "name: walk",
      "group: 7f3a2c10-95a1-4a67-9d1c-0a4a4be4d100",
      "directions: [south]",
      "spritesheet: https://cdn.example.test/walk-sheet.png",
      "status: completed",
    ].join("\n") }],
    isError: false,
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/walk-sheet.png");
  // The character validation path must still see the rotation stills.
  assertEquals(characterResult(result, "south")?.imageUrl, "https://cdn.example.test/rot-south.png");
});

Deno.test("parses markdown link and numbered spritesheet lines per direction", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animation_name: walk",
      "1. south [spritesheet](https://cdn.example.test/south.png)",
      "2. east [spritesheet](https://cdn.example.test/east.png)",
    ].join("\n") }],
  };
  assertEquals(animationResult(result, "walk", "south")?.imageUrl, "https://cdn.example.test/south.png");
  assertEquals(animationResult(result, "walk", "east")?.imageUrl, "https://cdn.example.test/east.png");
});

Deno.test("parses animation direction maps and data URL spritesheets", () => {
  const result = { structuredContent: { status: "completed", character_id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animations: [{ name: "walk", directions: { south: { status: "completed", spritesheet_url: "data:image/png;base64,AAAA", frame_count: 6 } } }] } };
  assertEquals(animationResult(result, "walk", "south"), { characterId: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animationGroupId: null, imageUrl: "data:image/png;base64,AAAA", frameUrls: [], frameData: [], frameCount: 6, status: "completed" });
});

Deno.test("parses string and data URL animation frames", () => {
  const result = { structuredContent: { character_id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animations: [{ animation_name: "idle", directions: [{ direction: "south", status: "ready", frames: ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"], frame_count: 2 }] }] } };
  assertEquals(animationResult(result, "idle", "south"), { characterId: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animationGroupId: null, imageUrl: null, frameUrls: [], frameData: ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"], frameCount: 2, status: "completed" });
});

Deno.test("parses nested last_response and inherits completed status for a direction", () => {
  const result = { result: { last_response: { character: { id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44" }, animations: [{ display_name: "run", directions: [{ direction: "east", spritesheet: "https://cdn.example.test/run.png" }] }], status: "completed" } } };
  assertEquals(animationResult(result, "run", "east"), { characterId: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animationGroupId: null, imageUrl: "https://cdn.example.test/run.png", frameUrls: [], frameData: [], frameCount: 0, status: "completed" });
});

Deno.test("does not use a different direction as the requested animation output", () => {
  const result = { structuredContent: { status: "completed", character_id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44", animations: [{ display_name: "walk", directions: [{ direction: "east", status: "completed", spritesheet_url: "https://cdn.example.test/east.png" }] }] } };
  assertEquals(animationResult(result, "walk", "south"), null);
});

Deno.test("summarizes provider response structure without retaining provider values", () => {
  const result = {
    content: [{ type: "text", text: [
      "status: completed",
      "id: 2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      "animations:",
      "  walk:",
      "    south: https://cdn.example.test/private.png?token=secret",
    ].join("\n") }],
    structuredContent: {
      character_id: "2ba78163-4be1-4e3f-8433-b2df9dddbb44",
      animations: [{ directions: [{ direction: "south", frames: ["private-frame-data"] }] }],
    },
  };

  const diagnostics = providerResponseDiagnostics(result);

  assertEquals(diagnostics, {
    keyPaths: [
      "content", "content[].text", "content[].type", "structuredContent",
      "structuredContent.animations", "structuredContent.animations[].directions",
      "structuredContent.animations[].directions[].direction",
      "structuredContent.animations[].directions[].frames",
      "structuredContent.character_id",
    ],
    textLabels: ["animations", "id", "other", "south", "status"],
    textShapes: [
      "0:animations:empty", "0:id:text", "0:status:status", "2:other:empty",
      "4:south:url",
    ],
    statusTokens: ["completed"],
    urlCount: 1,
  });
  const serialized = JSON.stringify(diagnostics);
  assertEquals(serialized.includes("2ba78163"), false);
  assertEquals(serialized.includes("cdn.example"), false);
  assertEquals(serialized.includes("secret"), false);
  assertEquals(serialized.includes("private-frame-data"), false);
});

Deno.test("maps explicit provider quota and rate errors to stable codes", async () => {
  for (const [message, code] of [
    ["generation balance: 0", "pixellab_quota_exceeded"],
    ["rate limit exceeded", "pixellab_rate_limited"],
  ] as const) {
    const client = new PixelLabCharacterClient("token", async () =>
      mcpResponse({ content: [{ type: "text", text: message }], isError: true }));
    const error = await assertRejects(() => client.listTools(), PixelLabCharacterError);
    assertEquals(error.code, code);
  }
});
