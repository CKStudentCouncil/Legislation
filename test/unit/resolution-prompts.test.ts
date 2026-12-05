import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stands in for Quasar's Dialog: each create() records its options and hands back an object whose onOk() records the callback, so a test can
// answer the dialogs in order, or cancel one by never answering it.
type Created = { options: Record<string, any>; ok?: (value: string) => void };
const created: Created[] = [];
vi.mock('quasar', () => ({
  Dialog: {
    create(options: Record<string, any>) {
      const entry: Created = { options };
      created.push(entry);
      return {
        onOk(callback: (value: string) => void) {
          entry.ok = callback;
        },
      };
    },
  },
}));

const { promptResolution, replacingResolution, withoutResolution, withResolution } = await import('src/ts/resolution-prompts.ts');

beforeEach(() => {
  created.length = 0;
});

describe('promptResolution', () => {
  it('asks for the title first, starting from the current one', () => {
    promptResolution('編輯決議文', { title: '舊標題', url: 'https://example.com/old' }, vi.fn());
    expect(created).toHaveLength(1);
    expect(created[0]!.options).toMatchObject({
      title: '編輯決議文',
      prompt: { model: '舊標題', label: '標題' },
      persistent: true,
      ok: true,
      cancel: true,
    });
  });

  it('then asks for the URL, starting from the current one, and answers with both', () => {
    const done = vi.fn();
    promptResolution('編輯決議文', { title: '舊標題', url: 'https://example.com/old' }, done);
    created[0]!.ok!('新標題');
    expect(created).toHaveLength(2);
    expect(created[1]!.options).toMatchObject({ title: '編輯決議文', prompt: { model: 'https://example.com/old', label: '連結' } });
    expect(done).not.toHaveBeenCalled();
    created[1]!.ok!('https://example.com/new');
    expect(done).toHaveBeenCalledExactlyOnceWith({ title: '新標題', url: 'https://example.com/new' });
  });

  it('answers nothing when the title dialog is cancelled, and opens no second one', () => {
    const done = vi.fn();
    promptResolution('新增決議文', { title: '', url: '' }, done);
    expect(created).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
  });

  it('answers nothing when the URL dialog is cancelled', () => {
    const done = vi.fn();
    promptResolution('新增決議文', { title: '', url: '' }, done);
    created[0]!.ok!('標題');
    expect(created).toHaveLength(2);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('the list helpers', () => {
  const a = { title: 'a', url: 'https://a.example' };
  const b = { title: 'b', url: 'https://b.example' };
  const c = { title: 'c', url: 'https://c.example' };

  it('add to the end, starting a list when there is none, without changing the original', () => {
    const original = [a];
    expect(withResolution(original, b)).toEqual([a, b]);
    expect(withResolution(undefined, b)).toEqual([b]);
    expect(original).toEqual([a]);
  });

  it('replace one entry without changing the original', () => {
    const original = [a, b];
    expect(replacingResolution(original, 1, c)).toEqual([a, c]);
    expect(original).toEqual([a, b]);
  });

  it('remove one entry without changing the original', () => {
    const original = [a, b, c];
    expect(withoutResolution(original, 1)).toEqual([a, c]);
    expect(original).toEqual([a, b, c]);
  });
});
