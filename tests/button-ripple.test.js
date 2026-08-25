import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("buttons provide an accessible CSS-only ripple hover treatment", async () => {
  const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");

  assert.match(styles, /button\s*\{[^}]*position:\s*relative/);
  assert.match(styles, /button::before\s*\{[^}]*content:\s*["']{2}/);
  assert.match(styles, /button:hover:not\(:disabled\)::before/);
  assert.match(styles, /button:focus-visible:not\(:disabled\)::before/);
  assert.match(styles, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
