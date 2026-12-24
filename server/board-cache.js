const TTL_SECONDS = 30;

const edgeCache = () => globalThis.caches?.default;
const keyFor = (request, name) => new URL(`/__board/${name}`, request.url).href;

/**
 * Answers from Cloudflare's edge cache when it can, so a busy board costs one database query per half minute.
 * `name` must come from checked values only, or made-up queries could get around the cache.
 * A cache that fails or is missing never breaks the board.
 */
export async function remember({ request, name, cache = edgeCache() }, load) {
  if (!cache) return load();
  const key = keyFor(request, name);
  try {
    const hit = await cache.match(key);
    if (hit) return await hit.json();
  } catch { /* Read the database instead. */ }
  const value = await load();
  try {
    await cache.put(key, Response.json(value, { headers: { "cache-control": `public, s-maxage=${TTL_SECONDS}` } }));
  } catch { /* The next request simply reads the database again. */ }
  return value;
}

/** Called when a run is stored, so players see their own new score at once. */
export async function forget({ request, names, cache = edgeCache() }) {
  if (!cache) return;
  await Promise.allSettled(names.map(async (name) => cache.delete(keyFor(request, name))));
}
