// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import LegislationHistoryDiffDialog from 'components/legislation/LegislationHistoryDiffDialog.vue';

const getDoc = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', () => ({ getFirestore: () => ({}), doc: (_db: unknown, ...path: string[]) => path.join('/'), getDoc }));
vi.mock('src/boot/vuefire.ts', () => ({ firebaseApp: {} }));
vi.mock('quasar', () => ({ Dark: { isActive: false } }));
// The diff library is not under test: show the two texts it is handed.
vi.mock('v-code-diff', async () => {
  const { h } = await import('vue');
  return { CodeDiff: { props: ['oldString', 'newString'], setup: (props: any) => () => h('pre', `${props.oldString}|${props.newString}`) } };
});

const passThrough = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
});

const older = { brief: '制定', amendedAt: new Date('2025-01-01'), contentId: 'v1' };
const newer = { brief: '修正第 1 條', amendedAt: new Date('2026-01-01'), contentId: 'v2' };

// What the SingleLegislationPage does on the first 修正差異 click: it creates the dialog already open.
function mountOpen() {
  return mount(LegislationHistoryDiffDialog, {
    props: {
      modelValue: true,
      selectedHistory: newer,
      compareTarget: 'previous',
      sortedHistory: [older, newer],
      currentContent: [],
      legislationId: 'CH002',
    },
    global: {
      components: {
        QDialog: passThrough,
        QCard: passThrough,
        QCardSection: passThrough,
        QNoSsr: passThrough,
        QBtn: passThrough,
        QSpinner: passThrough,
      },
      directives: { ClosePopup: {} },
      mocks: { $q: { screen: { lt: { md: false } } } },
    },
  });
}

describe('LegislationHistoryDiffDialog', () => {
  beforeEach(() => {
    getDoc.mockReset();
    getDoc.mockImplementation((path: string) => {
      const text = path.endsWith('/v1') ? '舊條文' : '新條文';
      return Promise.resolve({ exists: () => true, data: () => ({ content: [{ type: 'Clause', title: '第 1 條', content: text }] }) });
    });
  });

  it('loads both versions when it is created already open', async () => {
    const wrapper = mountOpen();
    await flushPromises();

    expect(getDoc.mock.calls.map(([path]) => path).sort()).toEqual(['legislation/CH002/historyContent/v1', 'legislation/CH002/historyContent/v2']);
    const [before, after] = wrapper.find('pre').text().split('|');
    expect(before).toContain('舊條文');
    expect(after).toContain('新條文');
  });

  it('does not read a version again when it is reopened', async () => {
    const wrapper = mountOpen();
    await flushPromises();
    await wrapper.setProps({ modelValue: false });
    await wrapper.setProps({ modelValue: true });
    await flushPromises();

    expect(getDoc).toHaveBeenCalledTimes(2);
  });
});
