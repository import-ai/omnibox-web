import { create } from 'zustand';

import type { SpaceType } from '@/interface';

type Activity = { sorting: SpaceType | null; drops: number };
const idle: Activity = { sorting: null, drops: 0 };
const useActivity = create(() => new Map<string, Activity>());

export function useOrderActivity(namespaceId: string) {
  return useActivity(state => state.get(namespaceId) ?? idle);
}

export function isSorting(namespaceId: string) {
  return !!useActivity.getState().get(namespaceId)?.sorting;
}

// Both roots share the lock: a single drop can write both sibling lists.
// Count queued drops too; a sort must not slip between two writes.
export async function runOrderChange(
  namespaceId: string,
  operation: SpaceType | 'drop',
  run: () => Promise<void> | void
) {
  const current = useActivity.getState().get(namespaceId) ?? idle;
  if (current.sorting || (current.drops && operation !== 'drop')) return;
  const next: Activity =
    operation === 'drop'
      ? { sorting: null, drops: current.drops + 1 }
      : { sorting: operation, drops: 0 };
  useActivity.setState(state => new Map(state).set(namespaceId, next), true);
  try {
    await run();
  } finally {
    useActivity.setState(state => {
      const updated = new Map(state);
      const drops = state.get(namespaceId)!.drops;
      if (drops > 1)
        updated.set(namespaceId, { sorting: null, drops: drops - 1 });
      else updated.delete(namespaceId);
      return updated;
    }, true);
  }
}
