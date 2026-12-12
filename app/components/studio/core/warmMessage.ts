/**
 * The message a GPU worker (koi pond, terrarium, wind fluid, Awards arena) posts to the page when its
 * one-time GPU work has finished: shaders compiled and linked, textures
 * uploaded, a real draw submitted and forced to completion (a one-pixel
 * `readPixels`). Or when it can never finish (context lost, compile error).
 * The page turns it into a loader readiness item (`loader/items.ts`).
 *
 * Plain data, no imports: workers and the page both load this file.
 */

export type WarmLayer = "koi" | "terrarium" | "wind" | "awards-arena";

export type WarmResult = { ok: true } | { ok: false; reason: string };

export type WarmMessage = { type: "warm"; layer: WarmLayer } & WarmResult;

export function isWarmMessage(data: unknown, layer: WarmLayer): data is WarmMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "warm" &&
    (data as { layer?: unknown }).layer === layer
  );
}

export function warmMessage(layer: WarmLayer, result: WarmResult): WarmMessage {
  return { type: "warm", layer, ...result };
}
