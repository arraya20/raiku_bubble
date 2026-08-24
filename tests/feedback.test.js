import assert from "node:assert/strict";
import test from "node:test";

import { createFeedback, getSoundProfile, triggerHaptic } from "../src/feedback.js";

test("creates Raiku feedback for standard match sizes", () => {
  assert.equal(createFeedback({ cleared: 3, combo: 1, color: "#fff" }).label, "RAIKU NICE!");
  assert.equal(createFeedback({ cleared: 4, combo: 1, color: "#fff" }).label, "RAIKU PERFECT!");
  assert.deepEqual(createFeedback({ cleared: 6, combo: 1, color: "#fff" }).haptic, [40, 20, 40]);
});

test("prioritizes combo feedback over ordinary match feedback", () => {
  const feedback = createFeedback({ cleared: 6, combo: 3, color: "#8e7dff" });

  assert.equal(feedback.label, "RAIKU UNSTOPPABLE!");
  assert.equal(feedback.intensity, 3);
  assert.deepEqual(feedback.haptic, [45, 20, 45]);
});

test("marks legendary chains as the strongest feedback", () => {
  const feedback = createFeedback({ cleared: 3, combo: 5, color: "#69e9ff" });

  assert.equal(feedback.label, "RAIKU LEGENDARY!");
  assert.equal(feedback.intensity, 4);
  assert.deepEqual(feedback.haptic, [60, 25, 60]);
});

test("triggerHaptic only invokes supported enabled feedback", () => {
  const received = [];
  const vibrate = (pattern) => received.push(pattern);

  triggerHaptic([20], true, vibrate);
  triggerHaptic([30], false, vibrate);
  triggerHaptic([40], true, undefined);

  assert.deepEqual(received, [[20]]);
});

test("getSoundProfile scales a match sound with feedback intensity", () => {
  assert.deepEqual(getSoundProfile(1), { frequency: 392, accentFrequency: 523.25, duration: 0.12 });
  assert.deepEqual(getSoundProfile(4), { frequency: 659.25, accentFrequency: 1046.5, duration: 0.24 });
});
