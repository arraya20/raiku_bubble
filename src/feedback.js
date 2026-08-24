const MATCH_FEEDBACK = [
  { min: 6, label: "RAIKU BLAST!", intensity: 3, haptic: [40, 20, 40] },
  { min: 4, label: "RAIKU PERFECT!", intensity: 2, haptic: [30] },
  { min: 3, label: "RAIKU NICE!", intensity: 1, haptic: [20] },
];

const COMBO_FEEDBACK = [
  { min: 5, label: "RAIKU LEGENDARY!", intensity: 4, haptic: [60, 25, 60] },
  { min: 3, label: "RAIKU UNSTOPPABLE!", intensity: 3, haptic: [45, 20, 45] },
  { min: 2, label: "RAIKU CHAIN!", intensity: 2, haptic: [35] },
];

function chooseRule(rules, value) {
  return rules.find((rule) => value >= rule.min);
}

export function createFeedback({ cleared, combo, color }) {
  const rule = chooseRule(COMBO_FEEDBACK, combo) ?? chooseRule(MATCH_FEEDBACK, cleared);
  return { ...rule, color };
}

export function triggerHaptic(pattern, enabled, vibrate = globalThis.navigator?.vibrate?.bind(globalThis.navigator)) {
  if (enabled && typeof vibrate === "function") vibrate(pattern);
}

export function getSoundProfile(intensity) {
  const profiles = {
    1: { frequency: 392, accentFrequency: 523.25, duration: 0.12 },
    2: { frequency: 440, accentFrequency: 659.25, duration: 0.15 },
    3: { frequency: 523.25, accentFrequency: 783.99, duration: 0.19 },
    4: { frequency: 659.25, accentFrequency: 1046.5, duration: 0.24 },
  };
  return profiles[Math.min(4, Math.max(1, intensity))];
}
