import type { Image } from './catalog';

export type MoveDirection = 'up' | 'down';

interface IndexedEntry<T extends Image> {
  item: T;
  index: number;
}

function normalizeVariantId(variantId: number | null | undefined): number | null {
  return variantId ?? null;
}

function compareSortOrder(a: number, b: number): number {
  const aVal = Number.isFinite(a) ? a : Number.POSITIVE_INFINITY;
  const bVal = Number.isFinite(b) ? b : Number.POSITIVE_INFINITY;
  return aVal - bVal;
}

function compareOptionalId(a?: number, b?: number): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);
  if (aValid && bValid) return a - b;
  if (aValid) return -1;
  if (bValid) return 1;
  return 0;
}

function groupEntriesByVariant<T extends Image>(items: readonly T[]): Map<number | null, IndexedEntry<T>[]> {
  const general: IndexedEntry<T>[] = [];
  const variantGroups = new Map<number, IndexedEntry<T>[]>();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const key = normalizeVariantId(item.variantId);
    const entry: IndexedEntry<T> = { item, index };
    if (key === null) {
      general.push(entry);
    } else {
      const list = variantGroups.get(key);
      if (list) {
        list.push(entry);
      } else {
        variantGroups.set(key, [entry]);
      }
    }
  }

  const ordered = new Map<number | null, IndexedEntry<T>[]>();
  if (general.length > 0) {
    ordered.set(null, general);
  }
  for (const [key, list] of variantGroups) {
    ordered.set(key, list);
  }
  return ordered;
}

function flattenAndRenumber<T extends Image>(groups: Map<number | null, T[]>): T[] {
  const result: T[] = [];
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i += 1) {
      result.push({
        ...list[i],
        variantId: normalizeVariantId(list[i].variantId),
        sortOrder: i + 1,
      });
    }
  }
  return result;
}

function groupItemsByVariant<T extends Image>(items: readonly T[]): Map<number | null, T[]> {
  const groups = new Map<number | null, T[]>();
  for (const [key, entries] of groupEntriesByVariant(items)) {
    groups.set(key, entries.map(entry => entry.item));
  }
  return groups;
}

export function normalizeImages<T extends Image>(items: readonly T[]): T[] {
  if (items.length === 0) return [];

  const groups = groupEntriesByVariant(items);

  let winningPrimaryIndex: number | null = null;
  for (const entries of groups.values()) {
    const primaries = entries.filter(entry => Boolean(entry.item.primaryImage));
    if (primaries.length > 0) {
      primaries.sort((a, b) => {
        const sortDiff = compareSortOrder(a.item.sortOrder, b.item.sortOrder);
        if (sortDiff !== 0) return sortDiff;
        const idDiff = compareOptionalId(a.item.id, b.item.id);
        if (idDiff !== 0) return idDiff;
        return a.index - b.index;
      });
      winningPrimaryIndex = primaries[0].index;
      break;
    }
  }

  const result: T[] = [];
  for (const entries of groups.values()) {
    const sorted = [...entries].sort((a, b) => {
      const aPrimary = a.index === winningPrimaryIndex;
      const bPrimary = b.index === winningPrimaryIndex;
      if (aPrimary !== bPrimary) return aPrimary ? -1 : 1;
      const sortDiff = compareSortOrder(a.item.sortOrder, b.item.sortOrder);
      if (sortDiff !== 0) return sortDiff;
      const idDiff = compareOptionalId(a.item.id, b.item.id);
      if (idDiff !== 0) return idDiff;
      return a.index - b.index;
    });

    for (let i = 0; i < sorted.length; i += 1) {
      const entry = sorted[i];
      result.push({
        ...entry.item,
        variantId: normalizeVariantId(entry.item.variantId),
        primaryImage: entry.index === winningPrimaryIndex,
        sortOrder: i + 1,
      });
    }
  }

  return result;
}

export function setPrimaryImage<T extends Image>(items: readonly T[], index: number): T[] {
  if (index < 0 || index >= items.length) {
    return items.map(item => ({ ...item }));
  }

  const target = items[index];
  const targetGroup = normalizeVariantId(target.variantId);
  const groups = groupEntriesByVariant(items);
  const nextGroups = new Map<number | null, T[]>();

  for (const [key, entries] of groups) {
    if (key === targetGroup) {
      const promoted: T = { ...target, variantId: targetGroup, primaryImage: true };
      const others = entries
        .filter(entry => entry.index !== index)
        .map(entry => ({ ...entry.item, primaryImage: false }));
      nextGroups.set(key, [promoted, ...others]);
    } else {
      nextGroups.set(
        key,
        entries.map(entry => ({ ...entry.item, primaryImage: false })),
      );
    }
  }

  return flattenAndRenumber(nextGroups);
}

export function changeImageVariant<T extends Image>(
  items: readonly T[],
  index: number,
  variantId: number | null,
): T[] {
  if (index < 0 || index >= items.length) {
    return items.map(item => ({ ...item }));
  }

  const target = items[index];
  const currentGroup = normalizeVariantId(target.variantId);
  const nextGroup = normalizeVariantId(variantId);

  if (currentGroup === nextGroup) {
    return flattenAndRenumber(groupItemsByVariant(items));
  }

  const remaining = items.filter((_, i) => i !== index);
  const groups = groupItemsByVariant(remaining);
  const moved: T = { ...target, variantId: nextGroup };

  const destination = groups.get(nextGroup);
  if (destination) {
    if (moved.primaryImage) {
      destination.unshift(moved);
    } else {
      destination.push(moved);
    }
    return flattenAndRenumber(groups);
  }

  if (nextGroup === null) {
    const reordered = new Map<number | null, T[]>();
    reordered.set(null, [moved]);
    for (const [key, list] of groups) {
      reordered.set(key, list);
    }
    return flattenAndRenumber(reordered);
  }

  groups.set(nextGroup, [moved]);
  return flattenAndRenumber(groups);
}

export function addImage<T extends Image = Image>(
  items: readonly T[],
  draft?: Partial<T>,
): T[] {
  const created = {
    ...(draft ?? {}),
    variantId: null,
    imageUrl: typeof draft?.imageUrl === 'string' ? draft.imageUrl : '',
    primaryImage: items.length === 0,
    sortOrder: 1,
  } as T;

  const groups = groupItemsByVariant(items);
  const general = groups.get(null);
  if (general) {
    general.push(created);
    return flattenAndRenumber(groups);
  }

  const reordered = new Map<number | null, T[]>();
  reordered.set(null, [created]);
  for (const [key, list] of groups) {
    reordered.set(key, list);
  }
  return flattenAndRenumber(reordered);
}

export function removeImage<T extends Image>(items: readonly T[], index: number): T[] {
  if (index < 0 || index >= items.length) {
    return items.map(item => ({ ...item }));
  }

  const remaining = items.filter((_, i) => i !== index);
  if (remaining.length === 0) return [];

  const renumbered = flattenAndRenumber(groupItemsByVariant(remaining));
  if (!renumbered.some(item => item.primaryImage)) {
    renumbered[0] = { ...renumbered[0], primaryImage: true };
  }

  return renumbered;
}

function findSwapTargetIndex<T extends Image>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): number | null {
  if (index < 0 || index >= items.length) return null;
  const current = items[index];
  if (current.primaryImage) return null;

  const groupKey = normalizeVariantId(current.variantId);
  const groupIndices: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (normalizeVariantId(items[i].variantId) === groupKey) {
      groupIndices.push(i);
    }
  }

  const posInGroup = groupIndices.indexOf(index);
  const neighborPos = direction === 'up' ? posInGroup - 1 : posInGroup + 1;
  if (neighborPos < 0 || neighborPos >= groupIndices.length) return null;

  const neighborIndex = groupIndices[neighborPos];
  if (items[neighborIndex].primaryImage) return null;

  return neighborIndex;
}

export function canMoveImage<T extends Image>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): boolean {
  return findSwapTargetIndex(items, index, direction) !== null;
}

export function moveImage<T extends Image>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): T[] {
  const neighborIndex = findSwapTargetIndex(items, index, direction);
  if (neighborIndex === null) {
    return items.map(item => ({ ...item }));
  }

  const swapped = [...items];
  const temp = swapped[index];
  swapped[index] = swapped[neighborIndex];
  swapped[neighborIndex] = temp;

  return flattenAndRenumber(groupItemsByVariant(swapped));
}
