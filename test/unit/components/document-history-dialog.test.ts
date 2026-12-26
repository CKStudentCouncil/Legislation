// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import DocumentHistoryDialog from 'components/documents/DocumentHistoryDialog.vue';
import { confirmAction } from 'src/ts/confirm.ts';

// The dialog against a stubbed function and a stubbed read of the live document: what a version list says changed, what the view beside it
// shows, and what the revert confirmation promises. The Quasar pieces are the smallest thing that keeps that observable.
const server = vi.hoisted((): { pages: object[]; current: Record<string, unknown>; calls: unknown[] } => ({ pages: [], current: {}, calls: [] }));

vi.mock('boot/vuefire.ts', () => ({
  useFunctionAsync: (name: string) =>
    Promise.resolve((data: unknown) => {
      server.calls.push([name, data]);
      return Promise.resolve({ data: server.pages.shift() });
    }),
}));
vi.mock('vuefire', async (original) => ({ ...(await original<object>()), useFirestore: () => ({}) }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<object>()),
  doc: () => ({}),
  getDoc: () => Promise.resolve({ data: () => server.current }),
}));
vi.mock('src/ts/utils.ts', () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock('src/ts/confirm.ts', () => ({ confirmAction: vi.fn() }));
vi.mock('src/ts/analytics.ts', () => ({ trackChoice: vi.fn() }));
vi.mock('src/ts/with-loading.ts', () => ({ withLoading: (task: () => Promise<unknown>) => task().then(() => true) }));

const passthrough = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
});
const QBtn = defineComponent({
  props: { label: { type: String, default: '' }, disable: Boolean },
  emits: ['click'],
  setup:
    (props, { emit }) =>
    () =>
      h('button', { 'data-label': props.label, disabled: props.disable, onClick: () => emit('click') }, props.label),
});
const QBtnToggle = defineComponent({
  props: { modelValue: { type: String, required: true }, options: { type: Array, required: true } },
  emits: ['update:modelValue'],
  setup:
    (props, { emit }) =>
    () =>
      h(
        'div',
        (props.options as { label: string; value: string }[]).map((o) =>
          h('button', { 'data-view': o.value, onClick: () => emit('update:modelValue', o.value) }, o.label),
        ),
      ),
});

const snapshot = {
  idPrefix: '建班立議函字',
  idNumber: '0810100001',
  type: 'Advisory',
  subject: '請提供預算執行情形',
  content: '<p>說明。</p>',
  toSpecific: ['ExecutiveDepartment'],
  confidentiality: 'Public',
  published: false,
  attachments: [] as object[],
};
const withFile = { ...snapshot, attachments: [{ description: '預算表', urls: ['https://example.test/a.pdf'] }] };

const version = (versionId: string, changeType: string, data: object) => ({
  versionId,
  changeType,
  snapshot: data,
  editedAt: 1_760_000_000_000,
  editedBy: { email: 'a@example.test', uid: '1', name: '王大明' },
});
const page = (versions: object[], nextBefore: string | null = null) => ({ versions: JSON.stringify(versions), nextBefore });

async function open(current: Record<string, unknown> = withFile) {
  server.current = current;
  const wrapper = mount(DocumentHistoryDialog, {
    props: { modelValue: true, docId: '建班立議函字第0810100001號', canRevert: true },
    global: {
      mocks: { $q: { screen: { lt: { sm: false, md: false } } } },
      directives: { 'close-popup': {} },
      components: {
        QDialog: passthrough,
        QCard: passthrough,
        QSpinner: passthrough,
        QTooltip: passthrough,
        QSpace: passthrough,
        QIcon: passthrough,
        QBtn,
        QBtnToggle,
      },
      stubs: { DocumentVersionPreview: { props: ['snapshot'], template: '<div class="preview" />' } },
    },
  });
  await flushPromises();
  return wrapper;
}

const listed = (wrapper: Awaited<ReturnType<typeof open>>) => wrapper.findAll('nav li').map((li) => li.text());

describe('DocumentHistoryDialog', () => {
  beforeEach(() => {
    server.pages = [];
    server.calls = [];
  });

  it('says in the list and beside it that a version added an attachment', async () => {
    server.pages = [page([version('2', 'update', withFile), version('1', 'create', snapshot)])];
    const wrapper = await open();
    expect(listed(wrapper)[0]).toContain('附件');
    expect(listed(wrapper)[1]).toContain('建立');
    const view = wrapper.find('.history__view').text();
    expect(view).toContain('新增');
    expect(view).toContain('預算表');
    expect(view).toContain('https://example.test/a.pdf');
  });

  it('compares a version with the document as it is stored now', async () => {
    server.pages = [page([version('1', 'create', snapshot)])];
    const wrapper = await open({ ...withFile, subject: '新主旨' });
    await wrapper.find('[data-view="diff"]').trigger('click');
    const view = wrapper.find('.history__view').text();
    expect(view).toContain('主旨');
    expect(view).toContain('預算表');
  });

  it('fetches the page before to compare the oldest version it has', async () => {
    server.pages = [page([version('2', 'update', withFile)], '2'), page([version('1', 'create', snapshot)])];
    const wrapper = await open();
    // The first version is also the last one loaded, so selecting a view of it asks for the next page.
    await wrapper.find('[data-view="preview"]').trigger('click');
    await wrapper.find('[data-view="changes"]').trigger('click');
    await flushPromises();
    expect(server.calls).toHaveLength(2);
    expect(wrapper.find('.history__view').text()).toContain('預算表');
  });

  it('names what a revert would change, and offers none that would change nothing', async () => {
    server.pages = [page([version('2', 'update', withFile), version('1', 'create', snapshot)])];
    const wrapper = await open();
    const revert = () => wrapper.find('[data-label="還原至此版本"]');
    expect(revert().attributes('disabled')).toBeDefined();

    await wrapper.findAll('nav li button')[1]!.trigger('click');
    expect(revert().attributes('disabled')).toBeUndefined();
    await revert().trigger('click');
    expect(vi.mocked(confirmAction).mock.calls[0]![0].message).toContain('這些會改回當時的樣子：附件。');
  });

  it('reads the list again until the entry of a restore is in it', async () => {
    vi.mocked(confirmAction).mockClear();
    const before = [version('2', 'update', withFile), version('1', 'create', snapshot)];
    // The list, the restore itself, a reading that is still without the restore's entry, and one that has it.
    server.pages = [page(before), {}, page(before), page([version('3', 'revert', snapshot), ...before])];
    const wrapper = await open();
    await wrapper.findAll('nav li button')[1]!.trigger('click');
    await wrapper.find('[data-label="還原至此版本"]').trigger('click');

    vi.useFakeTimers();
    try {
      vi.mocked(confirmAction).mock.calls[0]![1]();
      await vi.advanceTimersByTimeAsync(0);
      expect(listed(wrapper)).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1000);
      expect(listed(wrapper)).toHaveLength(3);
      expect(listed(wrapper)[0]).toContain('還原');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a change of 公文字號 as a change, with the versions from before it under it', async () => {
    const old = { ...snapshot, idNumber: '0810100009' };
    const renamed = { ...snapshot, renamedFrom: '建班立議函字第0810100009號' };
    server.pages = [
      page([{ ...version('2', 'create', renamed), renamedFrom: renamed.renamedFrom }, version(`${renamed.renamedFrom}/1`, 'create', old)]),
    ];
    const wrapper = await open(renamed);
    expect(listed(wrapper)[0]).toContain('更改字號');
    expect(listed(wrapper)[0]).toContain('字號');
    expect(listed(wrapper)[1]).toContain('建立');
    const view = wrapper.find('.history__view').text();
    expect(view).toContain('建班立議函字第0810100009號');
    expect(view).toContain('建班立議函字第0810100001號');

    // Restoring what it was before brings back no old number.
    await wrapper.findAll('nav li button')[1]!.trigger('click');
    expect(wrapper.find('[data-label="還原至此版本"]').attributes('disabled')).toBeDefined();
  });

  it('says where a renamed document came from when the versions before it cannot be found', async () => {
    server.pages = [page([version('1', 'create', { ...snapshot, renamedFrom: '建班立議函字第0810100009號' })])];
    const wrapper = await open(snapshot);
    expect(listed(wrapper)[0]).toContain('更改字號');
    expect(wrapper.find('.history__view').text()).toContain(
      '公文字號由 建班立議函字第0810100009號 改為 建班立議函字第0810100001號。找不到更改字號之前的版本紀錄。',
    );
  });
});
