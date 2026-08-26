import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const VERSION = "server-authority-2";

test("avatar release entrypoints and assets use one cache-busting version", async () => {
  const [html, main, arena, levels] = await Promise.all([
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../src/main.js", import.meta.url), "utf8"),
    readFile(new URL("../src/arena.js", import.meta.url), "utf8"),
    readFile(new URL("../src/levels.js", import.meta.url), "utf8"),
  ]);

  assert.match(html, new RegExp(`styles\\.css\\?v=${VERSION}`));
  assert.match(html, new RegExp(`src/main\\.js\\?v=${VERSION}`));
  assert.match(main, new RegExp(`\\./levels\\.js\\?v=${VERSION}`));
  assert.match(main, new RegExp(`\\./arena\\.js\\?v=${VERSION}`));
  assert.match(arena, new RegExp(`\\./levels\\.js\\?v=${VERSION}`));
  assert.match(arena, new RegExp(`\\./avatar-assets\\.js\\?v=${VERSION}`));
  assert.match(levels, new RegExp(`nova\\.jpg\\?v=${VERSION}`));

  for (const source of [main, arena]) {
    const internalImports = [...source.matchAll(/from "(\.\/[^"?]+\.js(?:\?v=[^"]+)?)"/g)];
    assert.ok(internalImports.length > 0);
    for (const [, specifier] of internalImports) {
      assert.ok(specifier.endsWith(`?v=${VERSION}`), `unversioned browser import: ${specifier}`);
    }
  }
});
