// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import AttachmentListEditor from 'components/AttachmentListEditor.vue';
import type { Attachment } from 'src/ts/models.ts';

// The Quasar pieces are replaced by the smallest thing that keeps the editor's own logic observable: a dialog that renders only while it is
// open, buttons that report their label, and a textarea. The editor's children are stubbed the same way, so what is under test is the
// dialog's draft handling and the events — what a page relies on to write the right thing.
const passthrough = (tag: string) =>
  defineComponent({
    name: tag,
    setup:
      (_, { slots }) =>
      () =>
        h('div', slots.default?.()),
  });

const QBtn = defineComponent({
  props: { label: { type: String, default: '' } },
  emits: ['click'],
  setup: (props, { emit, slots }) => () => h('button', { 'data-label': props.label, onClick: () => emit('click') }, [props.label, slots.default?.()]),
});

const QDialog = defineComponent({
  props: { modelValue: Boolean },
  setup: (props, { slots }) => () => (props.modelValue ? h('div', { class: 'dialog' }, slots.default?.()) : null),
});

const QInput = defineComponent({
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('textarea', { value: props.modelValue, onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value) }),
});

let uploaderAccepts = true;
const AttachmentUploaderStub = defineComponent({
  name: 'AttachmentUploader',
  setup: (_, { expose }) => {
    expose({ check: () => uploaderAccepts });
    return () => h('div', { class: 'uploader' });
  },
});

const ListEditorStub = defineComponent({
  name: 'ListEditor',
  props: { modelValue: { type: Array, default: () => [] } },
  emits: ['update:modelValue'],
  setup: () => () => h('div', { class: 'list-editor' }),
});

const VueDraggableStub = defineComponent({
  name: 'VueDraggable',
  props: { modelValue: { type: Array, default: () => [] }, disabled: Boolean },
  emits: ['update', 'update:modelValue'],
  setup: (_, { slots }) => () => h('div', { class: 'draggable' }, slots.default?.()),
});

const AttachmentDisplayStub = defineComponent({
  name: 'AttachmentDisplay',
  props: { attachment: { type: Object, required: true }, order: Number },
  setup: (props) => () => h('div', { class: 'attachment' }, (props.attachment as Attachment).description),
});

function mountEditor(list: Attachment[] | undefined, extra: Record<string, unknown> = {}) {
  uploaderAccepts = true;
  return mount(AttachmentListEditor, {
    props: { modelValue: list, filenamePrefix: 'x_附件_', defaultDraggable: true, ...extra },
    global: {
      // The dialog shell asks the screen's size.
      mocks: { $q: { screen: { lt: { sm: false } } } },
      components: {
        QBtn,
        QDialog,
        QInput,
        QCard: passthrough('QCard'),
        QCardSection: passthrough('QCardSection'),
        QCardActions: passthrough('QCardActions'),
        QToggle: passthrough('QToggle'),
        QIcon: passthrough('QIcon'),
        QTooltip: passthrough('QTooltip'),
      },
      stubs: { AttachmentUploader: AttachmentUploaderStub, ListEditor: ListEditorStub, VueDraggable: VueDraggableStub, AttachmentDisplay: AttachmentDisplayStub },
    },
  });
}

const twoAttachments = (): Attachment[] => [
  { description: '第一份', urls: ['https://a.example/1'] },
  { description: '第二份', urls: ['https://a.example/2', 'https://a.example/3'] },
];

const button = (wrapper: ReturnType<typeof mountEditor>, label: string) => wrapper.find(`button[data-label="${label}"]`);

describe('AttachmentListEditor', () => {
  it('shows nothing but the dialog host for a missing or empty list, and an add button only when given a label', () => {
    for (const list of [undefined, []]) {
      const wrapper = mountEditor(list);
      expect(wrapper.find('.draggable').exists()).toBe(false);
      expect(wrapper.find('button').exists()).toBe(false);
    }
    expect(button(mountEditor(undefined, { addLabel: '新增附件' }), '新增附件').exists()).toBe(true);
  });

  it('lists the attachments in order, with an edit and a delete button each', () => {
    const wrapper = mountEditor(twoAttachments());
    expect(wrapper.findAll('.attachment').map((a) => a.text())).toEqual(['第一份', '第二份']);
    expect(wrapper.findAll('.row')).toHaveLength(2);
  });

  it('adds: opens an empty dialog, and emits exactly { description, urls } once confirmed', async () => {
    const wrapper = mountEditor(twoAttachments(), { addLabel: '新增附件' });
    expect(wrapper.find('.dialog').exists()).toBe(false);
    await button(wrapper, '新增附件').trigger('click');
    expect(wrapper.find('.dialog').exists()).toBe(true);
    expect(wrapper.find('textarea').element.value).toBe('');

    await wrapper.find('textarea').setValue('新附件');
    wrapper.findComponent(ListEditorStub).vm.$emit('update:modelValue', ['https://b.example/'] as never);
    await nextTick();
    await button(wrapper, '加入附件').trigger('click');

    expect(wrapper.emitted('replace')).toBeUndefined();
    const added = wrapper.emitted('add')!;
    expect(added).toHaveLength(1);
    expect(added[0]).toEqual([{ description: '新附件', urls: ['https://b.example/'] }]);
  });

  it('edits a copy: the dialog opens filled in, the list is untouched, and replace carries the position', async () => {
    const list = twoAttachments();
    const wrapper = mountEditor(list);
    await wrapper.findAll('button').filter((b) => !b.attributes('data-label'))[2]!.trigger('click'); // the edit button of the second row
    expect(wrapper.find('textarea').element.value).toBe('第二份');

    await wrapper.find('textarea').setValue('改過的說明');
    expect(list[1]).toEqual({ description: '第二份', urls: ['https://a.example/2', 'https://a.example/3'] });

    await button(wrapper, '儲存').trigger('click');
    const replaced = wrapper.emitted('replace')!;
    expect(replaced).toHaveLength(1);
    const [index, attachment] = replaced[0] as [number, Attachment];
    expect(index).toBe(1);
    expect(attachment).toEqual({ description: '改過的說明', urls: ['https://a.example/2', 'https://a.example/3'] });
    expect(Object.keys(attachment).sort()).toEqual(['description', 'urls']); // no scratch field reaches Firestore
    expect(wrapper.emitted('add')).toBeUndefined();
  });

  it('does not let an earlier edit leak into the next add', async () => {
    const wrapper = mountEditor(twoAttachments(), { addLabel: '新增附件' });
    await wrapper.findAll('button').filter((b) => !b.attributes('data-label'))[0]!.trigger('click');
    await button(wrapper, '取消').trigger('click');
    await button(wrapper, '新增附件').trigger('click');
    await wrapper.find('textarea').setValue('全新');
    await button(wrapper, '加入附件').trigger('click');
    expect(wrapper.emitted('add')![0]).toEqual([{ description: '全新', urls: [] }]);
  });

  it('keeps the dialog open until the page closes it, so a failed write does not lose what was typed', async () => {
    const wrapper = mountEditor(twoAttachments(), { addLabel: '新增附件' });
    await button(wrapper, '新增附件').trigger('click');
    await wrapper.find('textarea').setValue('草稿');
    await button(wrapper, '加入附件').trigger('click');
    expect(wrapper.find('.dialog').exists()).toBe(true);
    expect(wrapper.find('textarea').element.value).toBe('草稿');

    (wrapper.vm as unknown as { close(): void }).close();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.dialog').exists()).toBe(false);
  });

  it('cancel closes without emitting', async () => {
    const wrapper = mountEditor(twoAttachments(), { addLabel: '新增附件' });
    await button(wrapper, '新增附件').trigger('click');
    await button(wrapper, '取消').trigger('click');
    expect(wrapper.find('.dialog').exists()).toBe(false);
    expect(wrapper.emitted('add')).toBeUndefined();
    expect(wrapper.emitted('replace')).toBeUndefined();
  });

  it('does not emit while the uploader says an upload is still running', async () => {
    const wrapper = mountEditor(twoAttachments(), { addLabel: '新增附件' });
    await button(wrapper, '新增附件').trigger('click');
    uploaderAccepts = false;
    await button(wrapper, '加入附件').trigger('click');
    expect(wrapper.emitted('add')).toBeUndefined();
    expect(wrapper.find('.dialog').exists()).toBe(true);
  });

  it('reports a delete with the attachment, and a drag with `reorder`', async () => {
    const list = twoAttachments();
    const wrapper = mountEditor(list);
    await wrapper.findAll('button').filter((b) => !b.attributes('data-label'))[1]!.trigger('click'); // the delete button of the first row
    expect(wrapper.emitted('remove')![0]![0]).toEqual(list[0]);

    wrapper.findComponent(VueDraggableStub).vm.$emit('update');
    expect(wrapper.emitted('reorder')).toHaveLength(1);
  });

  it('starts with dragging on or off as the page asks', () => {
    expect(mountEditor(twoAttachments(), { defaultDraggable: true }).findComponent(VueDraggableStub).props('disabled')).toBe(false);
    expect(mountEditor(twoAttachments(), { defaultDraggable: false }).findComponent(VueDraggableStub).props('disabled')).toBe(true);
  });
});
