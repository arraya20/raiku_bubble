import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("dashboard bubbles use the same Nova, Kai, and Mira avatar artwork as gameplay", async () => {
  const [html, styles] = await Promise.all([
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../styles.css", import.meta.url), "utf8"),
  ]);

  for (const avatar of ["nova", "kai", "mira"]) {
    assert.match(html, new RegExp(`<div class="hero-bubble bubble-${avatar}">\\s*<img[^>]+src="\\./assets/avatars/${avatar}\\.jpg\\?v=server-authority-1"`));
  }

  assert.match(styles, /\.hero-bubble\s*\{[^}]*box-shadow:[^}]*currentColor/);
  assert.match(styles, /\.hero-bubble img\s*\{[^}]*top:\s*13%/);
  assert.match(styles, /\.hero-bubble img\s*\{[^}]*width:\s*74%/);
  assert.match(styles, /\.hero-bubble img\s*\{[^}]*object-fit:\s*cover/);
  assert.match(styles, /\.hero-bubble::before\s*\{[^}]*z-index:\s*2/);
  assert.match(styles, /\.hero-bubble::after\s*\{[^}]*animation:\s*bubble-shine/);
});
