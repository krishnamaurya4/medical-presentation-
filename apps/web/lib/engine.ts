import "server-only";
import { orgAiKey } from "./aikey";

/** Calls the Python engine from server code only. The browser never sees the engine address or its token. */
export async function engine<T = unknown>(path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const base = process.env.ENGINE_URL?.trim();
  if (!base) throw new Error("The web app doesn't know where the engine is. In Vercel, add ENGINE_URL to the web project, then redeploy it.");
  const ai = await orgAiKey();
  let r: Response;
  try {
    r = await fetch(base.replace(/\/$/, "") + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-service-token": (process.env.ENGINE_TOKEN ?? "").trim().replace(/^["']|["']$/g, ""), ...(ai ? { "x-ai-key": ai } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    ...init,
    });
  } catch {
    throw new Error(`The web app couldn't reach the engine at ${base}. Check ENGINE_URL in the web project, and that the engine's /health page opens.`);
  }
  if (!r.ok) {
    let msg = `Engine error ${r.status}`;
    try { msg = (await r.json()).detail ?? msg; } catch {}
    if (r.status === 401) msg = "The engine refused the web app's token. ENGINE_TOKEN in the web project must be exactly the same as LM_SERVICE_TOKEN in the engine project. Redeploy both after changing them.";
    if (r.status === 503 && /SERVICE_TOKEN/.test(msg)) msg = "The engine has no LM_SERVICE_TOKEN yet. Add it in the engine project, then redeploy.";
    if (r.status === 404) msg = `The engine address in ENGINE_URL (${base}) doesn't look like the engine. Check it opens /health.`;
    throw new Error(msg);
  }
  return (r.headers.get("content-type") ?? "").includes("json") ? r.json() : (r as unknown as T);
}

/** Calls the engine with a given AI key instead of the organisation's saved one, to test a key before saving it. */
export async function engineWithKey<T = unknown>(path: string, key: string): Promise<T> {
  const base = process.env.ENGINE_URL?.trim();
  if (!base) throw new Error("ENGINE_URL isn't set in the web project.");
  const r = await fetch(base.replace(/\/$/, "") + path, { headers: { "x-service-token": (process.env.ENGINE_TOKEN ?? "").trim().replace(/^["']|["']$/g, ""), "x-ai-key": key }, cache: "no-store" });
  if (!r.ok) throw new Error(`Engine error ${r.status}`);
  return r.json();
}
