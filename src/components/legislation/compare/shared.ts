// What the three comparison views share that needs the browser or names things for the reader.
import type { ChangeStatus } from 'src/ts/legislation-compare.ts';

export const STATUS_LABEL: Record<ChangeStatus, string> = {
  modified: '修正',
  added: '新增',
  removed: '刪除',
  noted: '條文未改',
  unchanged: '未修正',
};

export const STATUS_TONE: Record<ChangeStatus, string> = {
  modified: 'tag--accent',
  added: 'tag--ins',
  removed: 'tag--del',
  noted: '',
  unchanged: '',
};

export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** Brings an element to rest below the fixed header (the element sets `scroll-margin-top`). */
export function scrollToElement(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
}
