import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateBubbleShine,
  calculateSquareCoverCrop,
  createAvatarImageRegistry,
  isAvatarImageReady,
} from "../src/avatar-assets.js";

test("createAvatarImageRegistry loads each configured local image once", () => {
  const created = [];
  const registry = createAvatarImageRegistry({
    nova: { imageSrc: "./assets/avatars/nova.jpg" },
    kai: { imageSrc: "./assets/avatars/kai.jpg" },
  }, () => {
    const image = {};
    created.push(image);
    return image;
  });

  assert.equal(created.length, 2);
  assert.equal(registry.get("nova").src, "./assets/avatars/nova.jpg");
  assert.equal(registry.get("kai").decoding, "async");
});

test("calculateSquareCoverCrop centers non-square artwork without distortion", () => {
  assert.deepEqual(calculateSquareCoverCrop({ naturalWidth: 600, naturalHeight: 400 }), {
    sx: 100,
    sy: 0,
    size: 400,
  });
});

test("isAvatarImageReady rejects images that have not decoded successfully", () => {
  assert.equal(isAvatarImageReady({ complete: true, naturalWidth: 512, naturalHeight: 512 }), true);
  assert.equal(isAvatarImageReady({ complete: true, naturalWidth: 0, naturalHeight: 0 }), false);
});

test("calculateBubbleShine animates normally and stays static for reduced motion", () => {
  const first = calculateBubbleShine({ time: 0, avatar: "nova", x: 72, y: 42, reducedMotion: false });
  const later = calculateBubbleShine({ time: 0.8, avatar: "nova", x: 72, y: 42, reducedMotion: false });
  const reducedFirst = calculateBubbleShine({ time: 0, avatar: "nova", x: 72, y: 42, reducedMotion: true });
  const reducedLater = calculateBubbleShine({ time: 9, avatar: "nova", x: 72, y: 42, reducedMotion: true });

  assert.notDeepEqual(first, later);
  assert.deepEqual(reducedFirst, reducedLater);
  assert.ok(first.alpha >= 0.28 && first.alpha <= 0.72);
});
