// The two questions the editors ask to add or change a 決議文 link — its title, then its URL — one dialog after the other. Client-only: it
// opens Quasar dialogs.
import { Dialog } from 'quasar';
import type { ResolutionUrl } from './models.ts';

/**
 * Asks for a title and then a URL, starting from `initial`, and calls `onDone` with the answers. Cancelling either dialog ends it without
 * calling `onDone`. `heading` is the dialog title, such as 新增決議文.
 */
export function promptResolution(heading: string, initial: ResolutionUrl, onDone: (resolution: ResolutionUrl) => void): void {
  Dialog.create({
    title: heading,
    prompt: { model: initial.title, label: '標題' },
    persistent: true,
    ok: true,
    cancel: true,
  }).onOk((title: string) => {
    Dialog.create({
      title: heading,
      prompt: { model: initial.url, label: '連結' },
      persistent: true,
      ok: true,
      cancel: true,
    }).onOk((url: string) => {
      onDone({ title, url });
    });
  });
}

/** `list` with `resolution` added at the end. */
export function withResolution(list: readonly ResolutionUrl[] | undefined, resolution: ResolutionUrl): ResolutionUrl[] {
  return [...(list ?? []), resolution];
}

/** `list` with the entry at `index` replaced. */
export function replacingResolution(list: readonly ResolutionUrl[], index: number, resolution: ResolutionUrl): ResolutionUrl[] {
  const updated = [...list];
  updated[index] = resolution;
  return updated;
}

/** `list` without the entry at `index`. */
export function withoutResolution(list: readonly ResolutionUrl[], index: number): ResolutionUrl[] {
  return list.filter((_, i) => i !== index);
}
