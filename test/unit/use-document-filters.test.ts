// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, toRaw } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { LocationQueryRaw } from 'vue-router';
import { DocumentGeneralIdentity, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { getCurrentReign } from 'src/ts/shared-utils.ts';
import { firstQueryValue, listQueryValues, normalizeQueryForCompare, pickSpecificIdentities, useDocumentFilters } from 'src/ts/use-document-filters.ts';

// A ref makes the enum instance it holds reactive, so what it hands back is a proxy of the instance, not the instance itself.
const raw = <T,>(value: T): T => toRaw(value);

async function setup(initialQuery: LocationQueryRaw = {}, props = { manage: false, filters: true }) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] });
  await router.push({ path: '/', query: initialQuery });
  await router.isReady();
  let filters!: ReturnType<typeof useDocumentFilters>;
  const wrapper = mount(
    defineComponent({
      setup() {
        filters = useDocumentFilters(props);
        return () => null;
      },
    }),
    { global: { plugins: [router] } },
  );
  const query = () => router.currentRoute.value.query;
  return { filters, router, wrapper, query };
}

afterEach(() => vi.useRealTimers());

describe('reading the URL into the filters', () => {
  it('sets every filter from the query it opens with', async () => {
    const { filters } = await setup({
      docId: '0811',
      reign: '80-1',
      before: '2025/09/01',
      after: '2025/08/01',
      type: 'Order',
      fromGeneric: 'JudicialCommittee',
      fromSpecific: ['Chairman', 'Speaker'],
      toSpecific: 'Chairman',
      published: 'false',
    });
    expect(filters.docId.value).toBe('0811');
    expect(filters.docIdInput.value).toBe('0811');
    expect(filters.reign.value).toBe('80-1');
    expect(filters.before.value).toBe('2025/09/01');
    expect(filters.after.value).toBe('2025/08/01');
    expect(raw(filters.type.value)).toBe(DocumentType.Order);
    expect(raw(filters.fromGeneric.value)).toBe(DocumentGeneralIdentity.JudicialCommittee);
    expect(filters.fromSpecific.value).toEqual([DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker]);
    expect(filters.toSpecific.value).toEqual([DocumentSpecificIdentity.Chairman]);
    expect(filters.published.value).toBe(false);
  });

  it('starts empty from an empty URL, in the current reign', async () => {
    const { filters } = await setup();
    expect(filters.reign.value).toBe(getCurrentReign());
    expect(filters.docId.value).toBeNull();
    expect(filters.type.value).toBeNull();
    expect(filters.fromSpecific.value).toEqual([]);
    expect(filters.published.value).toBeNull();
    expect(filters.manageScope.value).toBe('我起草的公文');
    expect(filters.hasActiveFilters).toBe(false);
  });

  it('has no reign at all, from an empty URL, on a page that does not filter by reign', async () => {
    const { filters } = await setup({}, { manage: false, filters: false });
    expect(filters.reign.value).toBeNull();
  });

  it('knows the page was opened with a search in its URL', async () => {
    expect((await setup({ type: 'Order' })).filters.hasActiveFilters).toBe(true);
    expect((await setup({ somethingElse: '1' })).filters.hasActiveFilters).toBe(false);
  });

  it('ignores values it does not know instead of failing', async () => {
    const { filters } = await setup({
      type: 'NoSuchType',
      fromSpecific: ['NoSuchRole', 'Chairman'],
      published: 'maybe',
      manageScope: '不存在的範圍',
      // Retired: every member of SpecialCommittee is gone, so filtering by it would ask Firestore for an empty list.
      fromGeneric: 'SpecialCommittee',
    });
    expect(filters.type.value).toBeNull();
    expect(filters.fromSpecific.value).toEqual([DocumentSpecificIdentity.Chairman]);
    expect(filters.published.value).toBeNull();
    expect(filters.manageScope.value).toBe('我起草的公文');
    expect(filters.fromGeneric.value).toBeNull();
  });

  it('takes a known manage scope from the URL', async () => {
    expect((await setup({ manageScope: '公開公文' })).filters.manageScope.value).toBe('公開公文');
  });

  it('takes the first of a value given more than once, where one is expected', async () => {
    expect(raw((await setup({ type: ['Order', 'Message'] })).filters.type.value)).toBe(DocumentType.Order);
  });
});

describe('writing the filters into the URL', () => {
  it('rewrites the URL when a filter changes, leaving out every filter that is empty', async () => {
    const { filters, query } = await setup({ reign: '80-1' });
    filters.type.value = DocumentType.Order;
    await nextTick();
    await flushPromises();
    expect(query()).toEqual({ reign: '80-1', type: 'Order' });
  });

  it('writes the identities as their firebase keys, and published as text', async () => {
    const { filters, query } = await setup({ reign: '80-1' });
    filters.fromSpecific.value = [DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker];
    filters.published.value = false;
    await nextTick();
    await flushPromises();
    expect(query()).toEqual({ reign: '80-1', fromSpecific: ['Chairman', 'Speaker'], published: 'false' });
  });

  it('keeps the parts of the query that are not filters', async () => {
    const { filters, query } = await setup({ reign: '80-1', d: 'keep-me' });
    filters.type.value = DocumentType.Order;
    await nextTick();
    await flushPromises();
    expect(query()).toEqual({ reign: '80-1', d: 'keep-me', type: 'Order' });
  });

  it('drops a filter from the URL when it is cleared', async () => {
    const { filters, query } = await setup({ reign: '80-1', type: 'Order' });
    filters.type.value = null;
    await nextTick();
    await flushPromises();
    expect(query()).toEqual({ reign: '80-1' });
  });

  it('puts the manage scope in the URL on a manage page, and not on the public index', async () => {
    const onManage = await setup({ reign: '80-1' }, { manage: true, filters: true });
    onManage.filters.published.value = true;
    await nextTick();
    await flushPromises();
    expect(onManage.query()).toEqual({ reign: '80-1', published: 'true', manageScope: '我起草的公文' });

    const onIndex = await setup({ reign: '80-1' }, { manage: false, filters: true });
    onIndex.filters.published.value = true;
    await nextTick();
    await flushPromises();
    expect(onIndex.query()).toEqual({ reign: '80-1', published: 'true' });
  });

  it('does not touch the URL when it already says what the filters say', async () => {
    const { filters, router } = await setup({ reign: '80-1', type: 'Order' });
    const replace = vi.spyOn(router, 'replace');
    filters.type.value = DocumentType.Order; // the very same value
    filters.reign.value = '80-1';
    await nextTick();
    await flushPromises();
    expect(replace).not.toHaveBeenCalled();
  });

  it('trims the 字號 and the reign it writes', async () => {
    const { filters, query } = await setup();
    filters.reign.value = ' 80-1 ';
    filters.docId.value = ' 0811 ';
    await nextTick();
    await flushPromises();
    expect(query()).toMatchObject({ reign: '80-1', docId: '0811' });
  });
});

describe('following the URL when it changes', () => {
  it('sets the filters when the URL changes under the page, as the back button does', async () => {
    const { filters, router } = await setup({ reign: '80-1', type: 'Order' });
    await router.push({ path: '/', query: { reign: '79-2', type: 'Message', published: 'true' } });
    await flushPromises();
    expect(filters.reign.value).toBe('79-2');
    expect(raw(filters.type.value)).toBe(DocumentType.Message);
    expect(filters.published.value).toBe(true);
  });

  it('clears the filters the new URL does not mention', async () => {
    const { filters, router } = await setup({ reign: '80-1', type: 'Order', before: '2025/09/01' });
    await router.push({ path: '/', query: { reign: '80-1' } });
    await flushPromises();
    expect(filters.type.value).toBeNull();
    expect(filters.before.value).toBeNull();
  });

  it('does not rewrite what is typed in the 字號 box when the URL only echoes the search back', async () => {
    vi.useFakeTimers();
    const { filters } = await setup({ docId: '0811' });
    filters.docIdInput.value = '0811 and more typed since'; // typed after the search that is about to echo
    // The echo of the search that is already applied: same docId in the URL as in the filters.
    filters.type.value = DocumentType.Order;
    await nextTick();
    await vi.advanceTimersByTimeAsync(0);
    await flushPromises();
    expect(filters.docIdInput.value).toBe('0811 and more typed since');
  });

  it('does set the box when the URL names another 字號, as a followed link does', async () => {
    const { filters, router } = await setup({ docId: '0811' });
    await router.push({ path: '/', query: { docId: '0812' } });
    await flushPromises();
    expect(filters.docId.value).toBe('0812');
    expect(filters.docIdInput.value).toBe('0812');
  });
});

describe('the 字號 box', () => {
  it('applies what is typed after half a second, so a search does not start on every keystroke', async () => {
    vi.useFakeTimers();
    const { filters } = await setup();
    filters.docIdInput.value = ' 0811 ';
    await nextTick();
    expect(filters.docId.value).toBeNull();
    await vi.advanceTimersByTimeAsync(499);
    expect(filters.docId.value).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(filters.docId.value).toBe('0811');
  });

  it('restarts the wait with each keystroke, so only the last one searches', async () => {
    vi.useFakeTimers();
    const { filters } = await setup();
    filters.docIdInput.value = '08';
    await nextTick();
    await vi.advanceTimersByTimeAsync(400);
    filters.docIdInput.value = '081';
    await nextTick();
    await vi.advanceTimersByTimeAsync(400);
    expect(filters.docId.value).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(filters.docId.value).toBe('081');
  });

  it('clears the search at once when the box is emptied with the ✕', async () => {
    vi.useFakeTimers();
    const { filters } = await setup({ docId: '0811' });
    filters.docIdInput.value = null;
    await nextTick();
    expect(filters.docId.value).toBeNull();
  });

  it('treats a box with only spaces as empty', async () => {
    vi.useFakeTimers();
    const { filters } = await setup({ docId: '0811' });
    filters.docIdInput.value = '   ';
    await nextTick();
    await vi.advanceTimersByTimeAsync(500);
    expect(filters.docId.value).toBeNull();
  });

  it('applies nothing after the page is gone', async () => {
    vi.useFakeTimers();
    const { filters, wrapper } = await setup();
    filters.docIdInput.value = '0811';
    await nextTick();
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(1000);
    expect(filters.docId.value).toBeNull();
  });
});

describe('the query helpers', () => {
  it('take the first of a repeated value, or the value itself, or nothing', () => {
    expect(firstQueryValue(['a', 'b'])).toBe('a');
    expect(firstQueryValue('a')).toBe('a');
    expect(firstQueryValue(undefined)).toBeUndefined();
  });

  it('list every string of a repeated value, one for a single value, and none for nothing', () => {
    expect(listQueryValues(['a', null, 'b'])).toEqual(['a', 'b']);
    expect(listQueryValues('a')).toEqual(['a']);
    expect(listQueryValues(undefined)).toEqual([]);
    expect(listQueryValues(null)).toEqual([]);
  });

  it('pick the identities named, in registry order, and skip names that are not registered', () => {
    expect(pickSpecificIdentities(['Speaker', 'Chairman', 'NoSuchRole'])).toEqual(
      Object.values(DocumentSpecificIdentity.VALUES).filter((i) => ['Speaker', 'Chairman'].includes(i.firebase)),
    );
  });

  it('compare queries regardless of key order, array order and undefined values', () => {
    const a = normalizeQueryForCompare({ b: '1', a: ['y', 'x'], c: undefined });
    const b = normalizeQueryForCompare({ a: ['x', 'y'], b: '1' });
    expect(a).toEqual(b);
    expect(normalizeQueryForCompare({ a: '1' })).not.toEqual(normalizeQueryForCompare({ a: '2' }));
    expect(normalizeQueryForCompare({ a: null })).toEqual([['a', null]]);
  });
});
