// @vitest-environment jsdom
import { shallowMount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DocumentRenderer from 'components/documents/DocumentRenderer.vue';
import DocumentOrderAnnouncement from 'components/documents/DocumentOrderAnnouncement.vue';
import { DocumentType } from 'src/ts/models.ts';
import { makeDocument } from '../helpers/fixtures.ts';

// DocumentRenderer picks a component by `doc.type.firebase`, with exact matches and `startsWith('Court')` / `startsWith('JudicialCommittee')` fallbacks.
// The BRANCH ORDER is load-bearing: the CourtReviewReport1/2/3 types must come before the `Court` catch-all, or they would all render as DocumentJudicial.
// shallowMount replaces every child with a stub named after it, so the rendered HTML says which branch was taken.
function renderedBy(type: { firebase: string }): string | undefined {
  const doc = makeDocument({ type: type as never });
  const wrapper = shallowMount(DocumentRenderer, { props: { doc } });
  return wrapper.html().match(/<([a-z0-9-]+)-stub/)?.[1];
}

const EXPECTED: Record<string, string> = {
  MeetingNotice: 'document-meeting-notice',
  Advisory: 'document-advisory',
  Announcement: 'document-order-announcement',
  Order: 'document-order-announcement',
  Message: 'document-message',
  Record: 'document-meeting-record',
  CourtReviewReport1: 'document-court-review-report',
  CourtReviewReport2: 'document-court-review-report',
  CourtReviewReport3: 'document-court-review-report',
  CourtIndictment: 'document-judicial',
  CourtVerdict: 'document-judicial',
  CourtNotification: 'document-judicial',
  CourtDocuments: 'document-judicial',
  CourtScrolls: 'document-judicial',
  CourtAppeals: 'document-judicial',
  CourtProsecutions: 'document-judicial',
  JudicialCommitteeDecision: 'document-judicial',
  JudicialCommitteeExplanation: 'document-judicial',
};

describe('DocumentRenderer', () => {
  it.each(Object.entries(EXPECTED))('renders %s with %s', (firebase, stub) => {
    expect(renderedBy(DocumentType.VALUES[firebase]!)).toBe(stub);
  });

  it('has an expectation for every registered document type, so a new type cannot be added without deciding how it renders', () => {
    expect(Object.keys(DocumentType.VALUES).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('renders the three review reports with the review-report component, not the Court catch-all', () => {
    const stubs = ['CourtReviewReport1', 'CourtReviewReport2', 'CourtReviewReport3'].map((key) => renderedBy(DocumentType.VALUES[key]!));
    expect(stubs).toEqual(['document-court-review-report', 'document-court-review-report', 'document-court-review-report']);
    expect(stubs).not.toContain('document-judicial');
  });

  it.each([
    ['Order', '令'],
    ['Announcement', '公告'],
  ])('tells the order/announcement component which one a %s is (%s)', (key, suffix) => {
    const doc = makeDocument({ type: DocumentType.VALUES[key]! });
    const wrapper = shallowMount(DocumentRenderer, { props: { doc } });
    expect(wrapper.findComponent(DocumentOrderAnnouncement).props('titleSuffix')).toBe(suffix);
  });

  it('degrades to a message naming the document, not a crash, for a type it does not know', () => {
    const doc = makeDocument({ type: { firebase: 'SomethingNew', translation: '新', prefix: '', code: '' } as never });
    const wrapper = shallowMount(DocumentRenderer, { props: { doc } });
    expect(wrapper.text()).toContain('本公文之資料有缺失');
    expect(wrapper.text()).toContain(doc.getFullId());
  });
});
