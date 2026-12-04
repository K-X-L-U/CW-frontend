const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function cropLimits(width, height) {
  const max = Math.min(width, height);
  return { min: Math.max(1, max * 0.1), max };
}

export function positionCrop(width, height, size, centerX, centerY) {
  return {
    x: clamp(centerX - size / 2, 0, width - size),
    y: clamp(centerY - size / 2, 0, height - size),
    size,
  };
}

export function resizeCrop(width, height, crop, corner, dx, dy) {
  const west = corner.includes('w');
  const north = corner.includes('n');
  const anchorX = west ? crop.x + crop.size : crop.x;
  const anchorY = north ? crop.y + crop.size : crop.y;
  const limit = Math.min(west ? anchorX : width - anchorX, north ? anchorY : height - anchorY);
  const delta = ((west ? -dx : dx) + (north ? -dy : dy)) / 2;
  const size = clamp(crop.size + delta, Math.min(cropLimits(width, height).min, limit), limit);
  return { x: west ? anchorX - size : anchorX, y: north ? anchorY - size : anchorY, size };
}
