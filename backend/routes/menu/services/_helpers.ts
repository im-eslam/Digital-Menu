export function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

export function isExactIdPermutation(
  submittedIds: readonly number[],
  existingIds: readonly number[]
): boolean {
  if (submittedIds.length !== existingIds.length) {
    return false;
  }

  const existing = new Set(existingIds);
  if (existing.size !== existingIds.length) {
    return false;
  }

  const seen = new Set<number>();
  for (const id of submittedIds) {
    if (!existing.has(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
  }

  return true;
}
