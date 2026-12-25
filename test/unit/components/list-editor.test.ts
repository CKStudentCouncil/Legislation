// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import ListEditor from '../../../src/components/ListEditor.vue';

const InputStub = defineComponent({
  props: { modelValue: { type: String, default: '' }, label: { type: String, default: undefined } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        'data-label': props.label,
        value: props.modelValue,
        onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
      });
  },
});

const ButtonStub = defineComponent({
  inheritAttrs: true,
  setup() {
    return () => h('button', { type: 'button' });
  },
});

function mountList(initial: string[] | undefined) {
  const model = ref(initial);
  const host = defineComponent({
    setup: () => () => h(ListEditor, { modelValue: model.value, itemLabel: '連結', 'onUpdate:modelValue': (v: string[]) => (model.value = v) }),
  });
  const wrapper = mount(host, { global: { components: { QInput: InputStub, QBtn: ButtonStub, QIcon: defineComponent({ render: () => h('i') }) } } });
  return {
    wrapper,
    model,
    field: () => wrapper.get('input[data-label="新增連結"]'),
    rows: () => wrapper.findAll('input').filter((i) => i.attributes('data-label') === undefined),
    button: (label: string) => wrapper.get(`button[aria-label="${label}"]`),
  };
}

describe('ListEditor', () => {
  it('has what is being typed in the list already, so a save made now keeps it', async () => {
    const list = mountList(['a']);
    await list.field().setValue(' https://b ');
    expect(list.model.value).toEqual(['a', 'https://b']);
    // Not yet shown as a row of its own.
    expect(list.rows()).toHaveLength(1);
  });

  it('follows the typing in one entry rather than adding one per character, and drops it when cleared', async () => {
    const list = mountList(undefined);
    await list.field().setValue('b');
    await list.field().setValue('bc');
    expect(list.model.value).toEqual(['bc']);
    await list.field().setValue('  ');
    expect(list.model.value).toEqual([]);
  });

  it('moves the entry into a row and empties the field on add', async () => {
    const list = mountList([]);
    await list.field().setValue('one');
    await list.button('加入連結').trigger('click');
    expect((list.field().element as HTMLInputElement).value).toBe('');
    expect(list.rows()).toHaveLength(1);
    await list.field().setValue('two');
    expect(list.model.value).toEqual(['one', 'two']);
  });

  it('keeps what is being typed last while a row is removed', async () => {
    const list = mountList(['a', 'b']);
    await list.field().setValue('c');
    await list.button('移除連結 1').trigger('click');
    expect(list.model.value).toEqual(['b', 'c']);
    await list.field().setValue('cd');
    expect(list.model.value).toEqual(['b', 'cd']);
  });

  it('leaves a list that was replaced from outside alone', async () => {
    const list = mountList([]);
    await list.field().setValue('typed');
    list.model.value = ['uploaded'];
    await list.wrapper.vm.$nextTick();
    await list.field().setValue('typed more');
    expect(list.model.value).toEqual(['uploaded', 'typed more']);
  });
});
