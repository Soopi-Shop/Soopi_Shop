import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server;
let normalizeImages;
let setPrimaryImage;
let changeImageVariant;
let addImage;
let removeImage;
let moveImage;
let canMoveImage;

function deepFreeze(list) {
  return Object.freeze(list.map(item => Object.freeze({ ...item })));
}

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
  });
  ({
    normalizeImages,
    setPrimaryImage,
    changeImageVariant,
    addImage,
    removeImage,
    moveImage,
    canMoveImage,
  } = await server.ssrLoadModule('/src/lib/imageOrder.ts'));
});

after(async () => {
  await server?.close();
});

test('normalizeImages puts primary first, resolves duplicate sortOrder by id then original order, groups null first, and does not mutate input', () => {
  const input = deepFreeze([
    { id: 30, variantId: 20, imageUrl: 'https://example.com/sku20-b.png', primaryImage: false, sortOrder: 1 },
    { id: 10, variantId: 20, imageUrl: 'https://example.com/sku20-a.png', primaryImage: false, sortOrder: 1 },
    { variantId: null, imageUrl: 'https://example.com/new-1.png', primaryImage: false, sortOrder: 1 },
    { id: 5, variantId: null, imageUrl: 'https://example.com/saved-5.png', primaryImage: false, sortOrder: 1 },
    { variantId: null, imageUrl: 'https://example.com/new-2.png', primaryImage: false, sortOrder: 1 },
    { id: 99, variantId: null, imageUrl: 'https://example.com/main.png', primaryImage: true, sortOrder: 9 },
    { id: 40, variantId: 10, imageUrl: 'https://example.com/sku10-a.png', primaryImage: false, sortOrder: 5 },
  ]);
  const snapshot = structuredClone(input);

  const result = normalizeImages(input);

  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    result.map(item => [item.variantId, item.imageUrl, item.primaryImage, item.sortOrder]),
    [
      [null, 'https://example.com/main.png', true, 1],
      [null, 'https://example.com/saved-5.png', false, 2],
      [null, 'https://example.com/new-1.png', false, 3],
      [null, 'https://example.com/new-2.png', false, 4],
      [20, 'https://example.com/sku20-a.png', false, 1],
      [20, 'https://example.com/sku20-b.png', false, 2],
      [10, 'https://example.com/sku10-a.png', false, 1],
    ],
  );
  assert.deepEqual(normalizeImages([]), []);
});

test('normalizeImages enforces a single primary image across all groups', () => {
  const input = deepFreeze([
    { id: 1, variantId: 10, imageUrl: 'https://example.com/sku.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/all.png', primaryImage: true, sortOrder: 2 },
    { id: 3, variantId: 10, imageUrl: 'https://example.com/sku-2.png', primaryImage: false, sortOrder: 2 },
  ]);

  const result = normalizeImages(input);

  assert.equal(result.filter(item => item.primaryImage).length, 1);
  assert.deepEqual(
    result.map(item => [item.id, item.primaryImage, item.sortOrder]),
    [
      [2, true, 1],
      [1, false, 1],
      [3, false, 2],
    ],
  );
});

test('setPrimaryImage moves chosen image to position 1 in its group while preserving relative order in same and other groups', () => {
  const sameGroup = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/b.png', primaryImage: false, sortOrder: 2 },
    { id: 3, variantId: null, imageUrl: 'https://example.com/c.png', primaryImage: false, sortOrder: 3 },
  ]);
  const sameGroupSnapshot = structuredClone(sameGroup);

  const promotedSame = setPrimaryImage(sameGroup, 2);

  assert.deepEqual(sameGroup, sameGroupSnapshot);
  assert.deepEqual(
    promotedSame.map(item => [item.id, item.primaryImage, item.sortOrder]),
    [
      [3, true, 1],
      [1, false, 2],
      [2, false, 3],
    ],
  );

  const multiGroup = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/b.png', primaryImage: false, sortOrder: 2 },
    { id: 3, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: false, sortOrder: 1 },
    { id: 4, variantId: 10, imageUrl: 'https://example.com/y.png', primaryImage: false, sortOrder: 2 },
    { id: 5, variantId: 10, imageUrl: 'https://example.com/z.png', primaryImage: false, sortOrder: 3 },
  ]);

  const promotedCross = setPrimaryImage(multiGroup, 3);

  assert.deepEqual(
    promotedCross.map(item => [item.id, item.variantId, item.primaryImage, item.sortOrder]),
    [
      [1, null, false, 1],
      [2, null, false, 2],
      [4, 10, true, 1],
      [3, 10, false, 2],
      [5, 10, false, 3],
    ],
  );
});

test('changeImageVariant appends non-primary to end of destination group, places primary at 1, and renumbers both groups', () => {
  const input = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/b.png', primaryImage: false, sortOrder: 2 },
    { id: 3, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: false, sortOrder: 1 },
    { id: 4, variantId: 10, imageUrl: 'https://example.com/y.png', primaryImage: false, sortOrder: 2 },
  ]);
  const snapshot = structuredClone(input);

  const movedNonPrimary = changeImageVariant(input, 1, 10);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    movedNonPrimary.map(item => [item.id, item.variantId, item.primaryImage, item.sortOrder]),
    [
      [1, null, true, 1],
      [3, 10, false, 1],
      [4, 10, false, 2],
      [2, 10, false, 3],
    ],
  );

  const movedPrimary = changeImageVariant(input, 0, 10);
  assert.deepEqual(
    movedPrimary.map(item => [item.id, item.variantId, item.primaryImage, item.sortOrder]),
    [
      [2, null, false, 1],
      [1, 10, true, 1],
      [3, 10, false, 2],
      [4, 10, false, 3],
    ],
  );

  const onlySkus = deepFreeze([
    { id: 3, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: true, sortOrder: 1 },
    { id: 4, variantId: 20, imageUrl: 'https://example.com/y.png', primaryImage: false, sortOrder: 1 },
  ]);
  const movedToGeneral = changeImageVariant(onlySkus, 1, null);
  assert.deepEqual(
    movedToGeneral.map(item => [item.id, item.variantId, item.sortOrder]),
    [
      [4, null, 1],
      [3, 10, 1],
    ],
  );
});

test('addImage appends to end of general group and only marks the first product image as primary', () => {
  const first = addImage([]);
  assert.deepEqual(first, [
    { variantId: null, imageUrl: '', primaryImage: true, sortOrder: 1 },
  ]);

  const withGroups = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: false, sortOrder: 1 },
  ]);
  const snapshot = structuredClone(withGroups);
  const appended = addImage(withGroups);
  assert.deepEqual(withGroups, snapshot);
  assert.deepEqual(
    appended.map(item => [item.variantId, item.imageUrl, item.primaryImage, item.sortOrder]),
    [
      [null, 'https://example.com/a.png', true, 1],
      [null, '', false, 2],
      [10, 'https://example.com/x.png', false, 1],
    ],
  );

  const onlySku = deepFreeze([
    { id: 2, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: true, sortOrder: 1 },
  ]);
  const addedGeneral = addImage(onlySku);
  assert.deepEqual(
    addedGeneral.map(item => [item.variantId, item.primaryImage, item.sortOrder]),
    [
      [null, false, 1],
      [10, true, 1],
    ],
  );
});

test('removeImage compacts sort orders and promotes the first remaining image when removing primary', () => {
  const input = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/b.png', primaryImage: false, sortOrder: 2 },
    { id: 3, variantId: null, imageUrl: 'https://example.com/c.png', primaryImage: false, sortOrder: 3 },
  ]);
  const snapshot = structuredClone(input);

  const removedMiddle = removeImage(input, 1);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    removedMiddle.map(item => [item.id, item.primaryImage, item.sortOrder]),
    [
      [1, true, 1],
      [3, false, 2],
    ],
  );

  const removedPrimary = removeImage(input, 0);
  assert.deepEqual(
    removedPrimary.map(item => [item.id, item.primaryImage, item.sortOrder]),
    [
      [2, true, 1],
      [3, false, 2],
    ],
  );

  const crossGroupPrimary = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: false, sortOrder: 1 },
    { id: 2, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: true, sortOrder: 1 },
    { id: 3, variantId: 10, imageUrl: 'https://example.com/y.png', primaryImage: false, sortOrder: 2 },
  ]);
  const removedCrossPrimary = removeImage(crossGroupPrimary, 1);
  assert.deepEqual(
    removedCrossPrimary.map(item => [item.id, item.variantId, item.primaryImage, item.sortOrder]),
    [
      [1, null, true, 1],
      [3, 10, false, 1],
    ],
  );

  assert.deepEqual(removeImage([input[0]], 0), []);
});

test('moveImage and canMoveImage swap within group, lock primary image, block crossing above primary, and allow moving position 1 in non-primary groups', () => {
  const input = deepFreeze([
    { id: 1, variantId: null, imageUrl: 'https://example.com/a.png', primaryImage: true, sortOrder: 1 },
    { id: 2, variantId: null, imageUrl: 'https://example.com/b.png', primaryImage: false, sortOrder: 2 },
    { id: 3, variantId: null, imageUrl: 'https://example.com/c.png', primaryImage: false, sortOrder: 3 },
    { id: 4, variantId: 10, imageUrl: 'https://example.com/x.png', primaryImage: false, sortOrder: 1 },
    { id: 5, variantId: 10, imageUrl: 'https://example.com/y.png', primaryImage: false, sortOrder: 2 },
  ]);
  const snapshot = structuredClone(input);

  // Primary image cannot move
  assert.equal(canMoveImage(input, 0, 'up'), false);
  assert.equal(canMoveImage(input, 0, 'down'), false);
  // Item right below primary cannot move up above primary, can move down
  assert.equal(canMoveImage(input, 1, 'up'), false);
  assert.equal(canMoveImage(input, 1, 'down'), true);
  // Last item in primary group can move up, cannot move down
  assert.equal(canMoveImage(input, 2, 'up'), true);
  assert.equal(canMoveImage(input, 2, 'down'), false);
  // Group without primary: pos 1 can move down, pos 2 can move up, neither crosses groups
  assert.equal(canMoveImage(input, 3, 'up'), false);
  assert.equal(canMoveImage(input, 3, 'down'), true);
  assert.equal(canMoveImage(input, 4, 'up'), true);
  assert.equal(canMoveImage(input, 4, 'down'), false);

  const movedDown = moveImage(input, 1, 'down');
  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    movedDown.map(item => [item.id, item.sortOrder]),
    [
      [1, 1],
      [3, 2],
      [2, 3],
      [4, 1],
      [5, 2],
    ],
  );

  const movedUp = moveImage(input, 2, 'up');
  assert.deepEqual(movedUp, movedDown);

  const blockedPrimaryMove = moveImage(input, 0, 'down');
  assert.deepEqual(blockedPrimaryMove, input);

  const blockedAbovePrimary = moveImage(input, 1, 'up');
  assert.deepEqual(blockedAbovePrimary, input);

  const movedNonPrimaryGroup = moveImage(input, 3, 'down');
  assert.deepEqual(
    movedNonPrimaryGroup.map(item => [item.id, item.variantId, item.sortOrder]),
    [
      [1, null, 1],
      [2, null, 2],
      [3, null, 3],
      [5, 10, 1],
      [4, 10, 2],
    ],
  );
});
