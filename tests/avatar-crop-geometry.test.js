import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cropLimits, positionCrop, resizeCrop } from '../src/avatar-crop-geometry.js';

test('moving a square crop stays inside wide and tall images', () => {
  assert.deepEqual(positionCrop(6000, 3, 3, 6000, 3), { x: 5997, y: 0, size: 3 });
  assert.deepEqual(positionCrop(3, 6000, 3, -300, -300), { x: 0, y: 0, size: 3 });
  assert.deepEqual(cropLimits(1, 2000), { min: 1, max: 1 });
});

test('each corner keeps its opposite corner fixed when growing or shrinking', () => {
  const crop = { x: 30, y: 40, size: 50 };
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const west = corner.includes('w');
    const north = corner.includes('n');
    const x = west ? -1 : 1;
    const y = north ? -1 : 1;
    const offset = (size) => ({
      x: west ? crop.x + crop.size - size : crop.x,
      y: north ? crop.y + crop.size - size : crop.y,
      size,
    });
    assert.deepEqual(resizeCrop(200, 150, crop, corner, x * 20, y * 20), offset(70), corner);
    assert.deepEqual(resizeCrop(200, 150, crop, corner, -x * 200, -y * 200), offset(15), corner);
  }
});

test('resizing is limited by the nearest edge measured from the opposite corner', () => {
  const crop = { x: 90, y: 12, size: 40 };
  assert.deepEqual(resizeCrop(6000, 55, crop, 'se', 900, 600), { x: 90, y: 12, size: 43 });
  assert.deepEqual(resizeCrop(6000, 55, crop, 'nw', -900, -600), { x: 78, y: 0, size: 52 });
});
