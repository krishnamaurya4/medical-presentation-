import "server-only";

/** Calls the Python engine from server code only. The browser never sees the engine address or its token. */
export async function engine<T = unknown>(path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const base = process.env.ENGINE_URL;
  if (!base) throw new Error("ENGINE_URL is not set");
  const r = await fetch(base.replace(/\/$/, "") + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-service-token": process.env.ENGINE_TOKEN ?? "" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    ...init,
  });
  if (!r.ok) {
    let msg = `Engine error ${r.status}`;
    try { msg = (await r.json()).detail ?? msg; } catch {}
    throw new Error(msg);
  }
  return (r.headers.get("content-type") ?? "").includes("json") ? r.json() : (r as unknown as T);
}
