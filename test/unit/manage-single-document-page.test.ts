// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { initializeApp } from 'firebase/app';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import ManageSingleDocumentPage from 'pages/manage/document/ManageSingleDocumentPage.vue';
import { currentReader, loggedInUser } from 'src/ts/auth.ts';
import { DocumentConfidentiality } from 'src/ts/models.ts';
import { makeDocument } from './helpers/fixtures.ts';

// The real page and the real vuefire, over a stand-in for Firestore that does the three things this page has to live with: the rules decide
// by who is asking, a listener they refused is never heard from again, and a new listener is answered from the SDK's cache, when it holds the
// document, before the rules have been asked.

interface Listener {
  path: string;
  next: (snapshot: unknown) => void;
  error: (error: unknown) => void;
  open: boolean;
  answered: boolean;
}

const fake = vi.hoisted(() => ({ listeners: [] as Listener[], cache: new Set<string>() }));

vi.mock('firebase/firestore', async (importOriginal) => {
  const db = {};
  return {
    ...(await importOriginal<object>()),
    doc: (_collection: unknown, id: string) => ({ type: 'document', path: id, converter: {}, firestore: db }),
    onSnapshot: (ref: { path: string }, ...rest: unknown[]) => {
      const [next, error] = rest.filter((arg) => typeof arg === 'function') as [Listener['next'], Listener['error']];
      const listener = { path: ref.path, next, error, open: true, answered: false };
      fake.listeners.push(listener);
      if (fake.cache.has(ref.path)) queueMicrotask(() => listener.open && next(snapshot(true)));
      return () => (listener.open = false);
    },
  };
});
// Who is signed in, without Firebase Auth: `currentReader` is what the real module derives from it.
vi.mock('src/ts/auth.ts', async () => {
  const { reactive, ref } = await import('vue');
  return { currentReader: ref(), loggedInUser: ref(null), loggedInUserClaims: reactive({ roles: [] }) };
});
// What the page only needs once something is pressed, and the parts of it that are not under test.
vi.mock('src/ts/model-converters.ts', () => ({ documentsCollection: () => null }));
vi.mock('src/ts/document-actions.ts', () => ({ stamp: vi.fn() }));
vi.mock('src/ts/utils.ts', () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock('src/ts/with-loading.ts', () => ({ withLoading: vi.fn() }));
vi.mock('src/ts/confirm.ts', () => ({ confirmAction: vi.fn() }));
vi.mock('src/ts/confetti.ts', () => ({ celebrate: vi.fn() }));
vi.mock('boot/vuefire.ts', () => ({ useFunctionAsync: vi.fn() }));
vi.mock('quasar', () => ({ useQuasar: () => ({ platform: { is: {} } }), date: {}, Loading: {} }));
vi.mock('components/FormDialog.vue', () => ({ default: { render: () => null } }));
vi.mock('components/ProEditor.vue', () => ({ default: { render: () => null } }));
vi.mock('components/AttachmentListEditor.vue', () => ({ default: { render: () => null } }));
vi.mock('components/DocumentSeparator.vue', () => ({ default: { render: () => null } }));
vi.mock('components/documents/DocumentDialog.vue', () => ({ default: { render: () => null } }));
vi.mock('components/documents/DocumentCollaboratorsDialog.vue', () => ({ default: { render: () => null } }));
vi.mock('components/documents/DocumentHistoryDialog.vue', () => ({ default: { render: () => null } }));
vi.mock('components/documents/DocumentRenderer.vue', async () => {
  const { h } = await import('vue');
  return { default: { props: { doc: null }, render: (props: { doc: { subject: string } }) => h('h1', props.doc.subject) } };
});

const ID = '建班立議函字第0810100004號';
const AUTHOR = { uid: 'speaker', email: 'speaker@example.test' };
const SUBJECT = '請行政部門提供預算執行情形';

let published = false;

function snapshot(fromCache: boolean) {
  const data = () => ({
    ...makeDocument({ subject: SUBJECT, authorEmail: AUTHOR.email, published, confidentiality: DocumentConfidentiality.Public }),
  });
  return { id: ID, exists: () => true, data, metadata: { fromCache } };
}

/** The server's answer to every listener still waiting for one, by the rules as they stand for whoever is signed in. */
async function serverAnswers() {
  for (const listener of fake.listeners.filter((l) => l.open && !l.answered)) {
    listener.answered = true;
    if (published || loggedInUser.value?.email === AUTHOR.email) {
      fake.cache.add(listener.path);
      listener.next(snapshot(false));
    } else {
      fake.cache.delete(listener.path);
      listener.open = false;
      listener.error(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    }
  }
  await flushPromises();
}

/** What the auth listener in src/ts/auth.ts does when the sign-in state is first known, and whenever it changes. */
async function signedInAs(user: typeof AUTHOR | null) {
  Object.assign(loggedInUser, { value: user });
  Object.assign(currentReader, { value: user?.uid ?? null });
  await flushPromises();
}

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);

let page: VueWrapper;

async function openPage() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/manage/document/:id', component: { render: () => null } }] });
  await router.push(`/manage/document/${encodeURIComponent(ID)}`);
  const stub = (tag: string) =>
    defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h(tag, slots.default?.()),
    });
  // A button keeps what it holds (menus, popups) to itself.
  const QBtn = defineComponent({ props: { label: { type: String, default: '' } }, setup: (props) => () => h('button', props.label) });
  page = mount(ManageSingleDocumentPage, {
    global: {
      plugins: [router],
      components: { QBtn, QPage: stub('main'), QIcon: stub('i'), QSkeleton: stub('span'), QSpace: stub('span') },
    },
  });
  await flushPromises();
}

function shown() {
  if (page.find('[aria-label="載入中"]').exists()) return 'loading';
  if (page.text().includes('查無此公文')) return 'not found';
  return page.text().includes(SUBJECT) ? 'the document' : page.text();
}

describe('the manage page of a 公文, and who is signed in', () => {
  beforeAll(() => {
    initializeApp({ projectId: 'demo-cksc-law' });
    process.on('unhandledRejection', onUnhandled);
  });
  afterAll(() => {
    process.off('unhandledRejection', onUnhandled);
  });
  beforeEach(() => {
    published = false;
    fake.listeners.length = 0;
    fake.cache.clear();
    unhandled.length = 0;
    Object.assign(currentReader, { value: undefined });
    Object.assign(loggedInUser, { value: null });
  });
  afterEach(() => {
    page.unmount();
  });

  it('asks for nothing until it knows who is asking', async () => {
    await openPage();

    expect(shown()).toBe('loading');
    expect(fake.listeners).toEqual([]);

    await signedInAs(AUTHOR);
    await serverAnswers();
    expect(shown()).toBe('the document');
    expect(fake.listeners).toHaveLength(1);
  });

  it('brings up a draft on sign-in and drops it on sign-out, leaving no refusal unhandled', async () => {
    await openPage();
    await signedInAs(null);
    await serverAnswers();
    expect(shown()).toBe('not found');

    await signedInAs(AUTHOR);
    await serverAnswers();
    expect(shown()).toBe('the document');
    expect(page.text()).toContain('草稿，尚未發布');

    // Gone at once, although the cache still holds it and the server has not refused yet.
    await signedInAs(null);
    expect(shown()).toBe('not found');
    await serverAnswers();
    expect(shown()).toBe('not found');

    await signedInAs(AUTHOR);
    await serverAnswers();
    expect(shown()).toBe('the document');

    expect(unhandled).toEqual([]);
  });

  it('keeps a published public document up for a reader who signs out', async () => {
    published = true;
    await openPage();
    await signedInAs(AUTHOR);
    await serverAnswers();

    await signedInAs(null);
    expect(shown()).toBe('the document');
    await serverAnswers();
    expect(shown()).toBe('the document');
  });
});
