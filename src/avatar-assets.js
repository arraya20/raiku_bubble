export function createAvatarImageRegistry(profiles, createImage = () => new Image()) {
  const registry = new Map();
  for (const [id, profile] of Object.entries(profiles)) {
    if (!profile.imageSrc) continue;
    const image = createImage();
    image.decoding = "async";
    image.src = profile.imageSrc;
    registry.set(id, image);
  }
  return registry;
}

export function calculateSquareCoverCrop(image) {
  const size = Math.min(image.naturalWidth, image.naturalHeight);
  return {
    sx: (image.naturalWidth - size) / 2,
    sy: (image.naturalHeight - size) / 2,
    size,
  };
}

export function isAvatarImageReady(image) {
  return Boolean(image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0);
}

export function calculateBubbleShine({ time, avatar, x, y, reducedMotion }) {
  const avatarSeed = [...avatar].reduce((total, character) => total + character.charCodeAt(0), 0);
  const offset = ((avatarSeed * 0.017) + (x * 0.0013) + (y * 0.0017)) % 1;
  const cycle = reducedMotion ? 0.35 : ((time * 0.55) + offset) % 1;
  const pulse = (Math.sin(cycle * Math.PI * 2) + 1) / 2;
  return {
    alpha: 0.28 + (pulse * 0.44),
    angle: -1.18 + (cycle * 0.58),
  };
}
