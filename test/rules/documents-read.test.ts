import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { and, collection, doc, getDoc, getDocs, or, orderBy, query, where } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  DOC_ID,
  FUTURE,
  PAST,
  anonymous,
  asUser,
  author,
  chairman,
  db,
  docData,
  noRole,
  seed,
  seedDocument,
  stranger,
  useRulesEnv,
  userWithRoles,
  type DocData,
} from './helpers';

const PATH = `documents/${DOC_ID}`;

describe('documents: reads', () => {
  const getEnv = useRulesEnv();

  describe('get by a signed-out visitor', () => {
    it('allows a published, Public document', async () => {
      await seedDocument(getEnv(), { published: true, confidentiality: 'Public' });
      await assertSucceeds(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('denies a published, Confidential document', async () => {
      await seedDocument(getEnv(), { published: true, confidentiality: 'Confidential' });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('denies an unpublished Public document that has an author', async () => {
      await seedDocument(getEnv(), { published: false, confidentiality: 'Public' });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('denies a Public document that has no `published` field at all (a draft written by something odd)', async () => {
      await seedDocument(getEnv(), { published: undefined });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('denies a published document without a `confidentiality` field (isPublic() errors, which is a deny)', async () => {
      await seedDocument(getEnv(), { confidentiality: undefined });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    // An author-less document is one that predates ownership (three spellings: the field absent, null, the string 'legacy'). It is read like any
    // other: Public and published, or not at all. It used to be readable by anyone while Public, published or not.
    it.each<[string, DocData]>([
      ['no authorEmail field', { authorEmail: undefined }],
      ['authorEmail null', { authorEmail: null }],
      ["authorEmail 'legacy'", { authorEmail: 'legacy' }],
    ])('denies an author-less Public draft (%s)', async (_label, overrides) => {
      await seedDocument(getEnv(), { published: false, ...overrides });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it.each<[string, DocData]>([
      ['no authorEmail field', { authorEmail: undefined }],
      ['authorEmail null', { authorEmail: null }],
      ["authorEmail 'legacy'", { authorEmail: 'legacy' }],
    ])('allows an author-less published Public document (%s)', async (_label, overrides) => {
      await seedDocument(getEnv(), { published: true, ...overrides });
      await assertSucceeds(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('denies an author-less Confidential draft', async () => {
      await seedDocument(getEnv(), { published: false, confidentiality: 'Confidential', authorEmail: undefined });
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });
  });

  describe('list queries by a signed-out visitor (SSR, the MCP server and the public list depend on these)', () => {
    async function seedMixedCollection() {
      const env = getEnv();
      await seed(env, 'documents/pub-1', docData({ idPrefix: 'p', idNumber: '1', published: true, confidentiality: 'Public' }));
      await seed(env, 'documents/pub-2', docData({ idPrefix: 'p', idNumber: '2', published: true, confidentiality: 'Public' }));
      await seed(env, 'documents/secret', docData({ idPrefix: 's', idNumber: '1', published: true, confidentiality: 'Confidential' }));
      await seed(env, 'documents/draft', docData({ idPrefix: 'd', idNumber: '1', published: false, confidentiality: 'Public' }));
      await seed(env, 'documents/legacy', docData({ idPrefix: 'l', idNumber: '1', published: false, authorEmail: undefined }));
    }
    const publicFilters = () => [where('published', '==', true), where('confidentiality', '==', 'Public')];

    it('succeeds with published == true AND confidentiality == Public, and returns only those documents', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      const snap = await assertSucceeds(getDocs(query(collection(firestore, 'documents'), ...publicFilters())));
      expect(snap.docs.map((d) => d.id).sort()).toEqual(['pub-1', 'pub-2']);
    });

    it('succeeds with the list ordering the site uses (published, publishedAt desc, createdAt desc)', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertSucceeds(
        getDocs(
          query(
            collection(firestore, 'documents'),
            and(where('published', '==', true), where('confidentiality', '==', 'Public')),
            orderBy('published', 'asc'),
            orderBy('publishedAt', 'desc'),
            orderBy('createdAt', 'desc'),
          ),
        ),
      );
    });

    it('succeeds when more filters are added on top of the two required ones', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertSucceeds(getDocs(query(collection(firestore, 'documents'), ...publicFilters(), where('idPrefix', '==', 'p'))));
    });

    it('fails without any filter', async () => {
      await seedMixedCollection();
      await assertFails(getDocs(collection(db(anonymous(getEnv())), 'documents')));
    });

    it('fails with only published == true', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(getDocs(query(collection(firestore, 'documents'), where('published', '==', true))));
    });

    // `published == true` IS required of an anonymous list query. It used not to be: `confidentiality == 'Public'` alone was enough, because in a list
    // query the rules see a `resource.data` made only of the query's own constraints, so a query that left `authorEmail` out matched the (since
    // removed) author-less-and-Public branch for the whole query, and Firestore returned EVERY Public document, unpublished authored drafts included.
    it('fails with only confidentiality == Public, which used to return every unpublished Public draft', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(getDocs(query(collection(firestore, 'documents'), where('confidentiality', '==', 'Public'))));
    });

    it('fails with published == false AND confidentiality == Public, which used to return the drafts', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(
        getDocs(query(collection(firestore, 'documents'), where('published', '==', false), where('confidentiality', '==', 'Public'))),
      );
    });

    it('fails when the query constrains authorEmail to a real person', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(
        getDocs(
          query(collection(firestore, 'documents'), where('confidentiality', '==', 'Public'), where('authorEmail', '==', 'author@example.com')),
        ),
      );
    });

    it('fails with published == true AND confidentiality == Confidential', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(
        getDocs(query(collection(firestore, 'documents'), where('published', '==', true), where('confidentiality', '==', 'Confidential'))),
      );
    });

    it('fails when confidentiality is only constrained to a set that includes Confidential', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(
        getDocs(
          query(collection(firestore, 'documents'), where('published', '==', true), where('confidentiality', 'in', ['Public', 'Confidential'])),
        ),
      );
    });

    it('fails when the public filters are only one branch of an or()', async () => {
      await seedMixedCollection();
      const firestore = db(anonymous(getEnv()));
      await assertFails(
        getDocs(
          query(
            collection(firestore, 'documents'),
            or(and(where('published', '==', true), where('confidentiality', '==', 'Public')), where('idPrefix', '==', 's')),
          ),
        ),
      );
    });
  });

  describe('Confidential published documents', () => {
    const confidential = (overrides: DocData = {}): DocData => ({ published: true, confidentiality: 'Confidential', ...overrides });

    it('lets a user whose role is in `viewers` read it', async () => {
      await seedDocument(getEnv(), confidential({ viewers: ['FinancialCommittee'] }));
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });

    it('denies a signed-in user whose roles are not in `viewers`, while it is not declassified', async () => {
      await seedDocument(getEnv(), confidential({ viewers: ['Speaker'] }));
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });

    it('denies a signed-in user with no `viewers` list on the document at all', async () => {
      await seedDocument(getEnv(), confidential());
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });

    it('denies an account with no roles claim even if `viewers` is present', async () => {
      await seedDocument(getEnv(), confidential({ viewers: ['FinancialCommittee'] }));
      await assertFails(getDoc(doc(db(asUser(getEnv(), noRole)), PATH)));
    });

    it('denies a signed-in user before declassifyAt', async () => {
      await seedDocument(getEnv(), confidential({ declassifyAt: FUTURE }));
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });

    it('lets any signed-in user read it once declassifyAt has passed (even one with no roles claim)', async () => {
      await seedDocument(getEnv(), confidential({ declassifyAt: PAST }));
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), noRole)), PATH)));
    });

    it('treats declassifyAt: null as "never declassified"', async () => {
      await seedDocument(getEnv(), confidential({ declassifyAt: null }));
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });

    it('never lets a signed-out visitor read it, not before and not after declassifyAt, and not when viewers is set', async () => {
      await seedDocument(getEnv(), confidential({ declassifyAt: FUTURE, viewers: ['FinancialCommittee'] }));
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
      await seedDocument(getEnv(), confidential({ declassifyAt: PAST, viewers: ['FinancialCommittee'] }));
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it('does not declassify an UNPUBLISHED confidential document, whatever declassifyAt says', async () => {
      await seedDocument(getEnv(), confidential({ published: false, declassifyAt: PAST }));
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
    });
  });

  describe('drafts and the collaborator tiers', () => {
    const draft = (overrides: DocData = {}): DocData => ({ published: false, ...overrides });

    it('lets the author (matched by token email) read their own draft', async () => {
      await seedDocument(getEnv(), draft());
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), author)), PATH)));
    });

    it('lets the author read their own Confidential draft', async () => {
      await seedDocument(getEnv(), draft({ confidentiality: 'Confidential' }));
      await assertSucceeds(getDoc(doc(db(asUser(getEnv(), author)), PATH)));
    });

    it('does not recognise the author when the token carries no email claim', async () => {
      await seedDocument(getEnv(), draft());
      const ctx = getEnv().authenticatedContext('uid-author', { roles: ['StudentCouncilSecretary'] });
      await assertFails(getDoc(doc(db(ctx), PATH)));
    });

    it('denies a stranger, an account with no roles claim and a signed-out visitor', async () => {
      await seedDocument(getEnv(), draft());
      await assertFails(getDoc(doc(db(asUser(getEnv(), stranger)), PATH)));
      await assertFails(getDoc(doc(db(asUser(getEnv(), noRole)), PATH)));
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });

    it("does not let council leadership read somebody else's draft just for being leadership", async () => {
      await seedDocument(getEnv(), draft());
      await assertFails(getDoc(doc(db(asUser(getEnv(), chairman)), PATH)));
    });

    it.each<[string, DocData, boolean]>([
      ['viewerEmails (by email)', { viewerEmails: ['stranger@example.com'] }, true],
      ['editorEmails (by email)', { editorEmails: ['stranger@example.com'] }, true],
      ['managerEmails (by email)', { managerEmails: ['stranger@example.com'] }, true],
      ['editorRoles (by role)', { editorRoles: ['FinancialCommittee'] }, true],
      ['managerRoles (by role)', { managerRoles: ['FinancialCommittee'] }, true],
      // `viewers` (a role list) opens a PUBLISHED Confidential document, not a draft: a draft is opened by the editor tiers and by viewerEmails.
      ['viewers (by role)', { viewers: ['FinancialCommittee'] }, false],
      ['viewerEmails naming somebody else', { viewerEmails: ['someone-else@example.com'] }, false],
      ['editorRoles naming another role', { editorRoles: ['Speaker'] }, false],
      ['an empty viewerEmails list', { viewerEmails: [] }, false],
    ])('grant via %s on a draft: readable = %s', async (_label, grant, allowed) => {
      await seedDocument(getEnv(), draft(grant));
      const read = getDoc(doc(db(asUser(getEnv(), stranger)), PATH));
      await (allowed ? assertSucceeds(read) : assertFails(read));
    });

    it('does not extend an email grant to a token that has no email claim', async () => {
      await seedDocument(getEnv(), draft({ viewerEmails: ['stranger@example.com'] }));
      const ctx = getEnv().authenticatedContext('uid-stranger', { roles: ['FinancialCommittee'] });
      await assertFails(getDoc(doc(db(ctx), PATH)));
    });

    it('does not extend a grant to a signed-out visitor', async () => {
      await seedDocument(getEnv(), draft({ viewerEmails: ['stranger@example.com'], editorRoles: ['FinancialCommittee'] }));
      await assertFails(getDoc(doc(db(anonymous(getEnv())), PATH)));
    });
  });

  describe('list queries by a signed-in user (the shapes DocumentsPage builds)', () => {
    async function seedMixedCollection() {
      const env = getEnv();
      await seed(env, 'documents/mine', docData({ idPrefix: 'm', idNumber: '1', published: false, authorEmail: 'stranger@example.com' }));
      await seed(env, 'documents/theirs', docData({ idPrefix: 't', idNumber: '1', published: false }));
      await seed(env, 'documents/pub', docData({ idPrefix: 'p', idNumber: '1' }));
      await seed(
        env,
        'documents/secret',
        docData({ idPrefix: 's', idNumber: '1', confidentiality: 'Confidential', viewers: ['FinancialCommittee'] }),
      );
      await seed(env, 'documents/secret-closed', docData({ idPrefix: 'c', idNumber: '1', confidentiality: 'Confidential', viewers: ['Speaker'] }));
    }

    it('lets a user list their own documents with authorEmail == their email', async () => {
      await seedMixedCollection();
      const firestore = db(asUser(getEnv(), stranger));
      const snap = await assertSucceeds(getDocs(query(collection(firestore, 'documents'), where('authorEmail', '==', 'stranger@example.com'))));
      expect(snap.docs.map((d) => d.id)).toEqual(['mine']);
    });

    it("denies listing another author's documents by authorEmail", async () => {
      await seedMixedCollection();
      const firestore = db(asUser(getEnv(), stranger));
      await assertFails(getDocs(query(collection(firestore, 'documents'), where('authorEmail', '==', 'author@example.com'))));
    });

    it('allows the full manage-page query: own OR public-published OR confidential-published-for-my-roles', async () => {
      await seedMixedCollection();
      const firestore = db(asUser(getEnv(), stranger));
      const snap = await assertSucceeds(
        getDocs(
          query(
            collection(firestore, 'documents'),
            or(
              where('authorEmail', '==', 'stranger@example.com'),
              and(where('published', '==', true), where('confidentiality', '==', 'Public')),
              and(
                where('published', '==', true),
                where('confidentiality', '==', 'Confidential'),
                where('viewers', 'array-contains-any', ['FinancialCommittee']),
              ),
            ),
          ),
        ),
      );
      expect(snap.docs.map((d) => d.id).sort()).toEqual(['mine', 'pub', 'secret']);
    });

    it('allows the public-published branch for a signed-in user, and nothing wider', async () => {
      await seedMixedCollection();
      const firestore = db(asUser(getEnv(), stranger));
      await assertSucceeds(
        getDocs(query(collection(firestore, 'documents'), where('published', '==', true), where('confidentiality', '==', 'Public'))),
      );
      await assertFails(getDocs(query(collection(firestore, 'documents'), where('published', '==', true))));
      await assertFails(getDocs(collection(firestore, 'documents')));
    });

    it('denies the confidential branch when the roles it asks for are not the roles in the token', async () => {
      await seedMixedCollection();
      // The query asks for FinancialCommittee's documents while the token only holds InfoTechDivision: the rules cannot prove every
      // possible result readable, so Firestore rejects the whole query.
      const firestore = db(asUser(getEnv(), userWithRoles('x', 'InfoTechDivision')));
      await assertFails(
        getDocs(
          query(
            collection(firestore, 'documents'),
            where('published', '==', true),
            where('confidentiality', '==', 'Confidential'),
            where('viewers', 'array-contains-any', ['FinancialCommittee']),
          ),
        ),
      );
    });
  });
});
