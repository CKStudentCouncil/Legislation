// The line between the two sides of a comparison, which the reader may drag. Client-only.
import { reactive } from 'vue';
import { trackChoice } from 'src/ts/analytics.ts';

export const SPLIT_MIN = 0.25;
export const SPLIT_MAX = 0.75;

export type SplitKind = 'table' | 'side' | 'rewrite' | 'draft';

export interface Split {
  /** The first side's share of the two together. */
  share: number;
  move(share: number): void;
  reset(): void;
  /** The reader has let go: remember where the line was left. */
  keep(): void;
}

const splits = new Map<SplitKind, Split>();
const clamp = (share: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, share));
const storageKey = (kind: SplitKind) => `compare-split:${kind}`;

// Storage may be full or turned off: the line then holds for this visit only.
function read(kind: SplitKind): number | undefined {
  try {
    const share = Number.parseFloat(window.localStorage.getItem(storageKey(kind)) ?? '');
    return Number.isFinite(share) ? clamp(share) : undefined;
  } catch {
    return undefined;
  }
}

function write(kind: SplitKind, share: number | undefined) {
  try {
    if (share === undefined) window.localStorage.removeItem(storageKey(kind));
    else window.localStorage.setItem(storageKey(kind), share.toFixed(3));
  } catch {
    // nothing to do
  }
}

/** One split for each kind of comparison, so that every pair of that kind moves together. */
export function useSplit(kind: SplitKind, initial = 0.5): Split {
  const existing = splits.get(kind);
  if (existing) return existing;
  let kept = read(kind) ?? initial;
  const split = reactive<Split>({
    share: kept,
    move(share) {
      this.share = clamp(share);
    },
    reset() {
      this.share = kept = initial;
      write(kind, undefined);
      trackChoice('compare_split', `${kind}_reset`);
    },
    keep() {
      if (this.share === kept) return;
      kept = this.share;
      write(kind, kept);
      trackChoice('compare_split', `${kind}_${Math.round(kept * 10) * 10}`);
    },
  });
  splits.set(kind, split);
  return split;
}
