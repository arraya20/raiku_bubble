const USERNAME_KEY = "raiku-bubble.username";
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const PREFIXES = ["Jungle", "Moss", "Lime"];
const CALLSIGNS = ["Nova", "Kai", "Mira", "Zen", "Luma"];

function storageOrDefault(storage) {
  return storage ?? globalThis.localStorage;
}

export function validateUsername(username) {
  const value = String(username ?? "");
  return {
    valid: USERNAME_PATTERN.test(value),
    value,
  };
}

export function createRandomUsername(random = Math.random) {
  const prefix = PREFIXES[Math.floor(random() * PREFIXES.length)];
  const callsign = CALLSIGNS[Math.floor(random() * CALLSIGNS.length)];
  const suffix = Math.floor(random() * 90) + 10;
  return `${prefix}_${callsign}_${suffix}`;
}

export function loadStoredUsername(storage) {
  try {
    const value = storageOrDefault(storage)?.getItem(USERNAME_KEY) ?? "";
    return validateUsername(value).valid ? value : "";
  } catch {
    return "";
  }
}

export function saveUsername(username, storage) {
  const { valid, value } = validateUsername(username);
  if (!valid) return false;
  try {
    storageOrDefault(storage)?.setItem(USERNAME_KEY, value);
    return true;
  } catch {
    return false;
  }
}
