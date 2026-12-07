// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DocumentCourtReviewReport from 'components/documents/DocumentCourtReviewReport.vue';
import DocumentOrderAnnouncement from 'components/documents/DocumentOrderAnnouncement.vue';
import { DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { makeDocument } from '../helpers/fixtures.ts';

// One component each now stands in for what used to be DocumentCourtReviewReport1/2/3 and DocumentOrder/DocumentAnnouncement. The pages
// differ only in their second heading, so that heading is what these pin.
const stubs = { SafeHtml: true, DocumentSeparator: true };

// The two centred headings (the body, then the issuer's title). A published order or announcement also has its date in a `.text-h4` further down.
function headings(wrapper: ReturnType<typeof mount>) {
  return wrapper
    .findAll('.text-h4')
    .slice(0, 2)
    .map((node) => node.text());
}

describe('DocumentCourtReviewReport', () => {
  it.each([
    ['CourtReviewReport1', '作為憲章審查審查報告'],
    ['CourtReviewReport2', '法規範憲章審查審查報告'],
    ['CourtReviewReport3', '裁判憲章審查審查報告'],
  ])('titles a %s "%s"', (key, title) => {
    const doc = makeDocument({ type: DocumentType.VALUES[key]! });
    const wrapper = mount(DocumentCourtReviewReport, { props: { doc }, global: { stubs } });
    expect(headings(wrapper)).toEqual(['臺北市立建國中學班聯會', title]);
  });

  it('shows the id and the date, and has no signature block', () => {
    const doc = makeDocument({ type: DocumentType.CourtReviewReport2 });
    const wrapper = mount(DocumentCourtReviewReport, { props: { doc }, global: { stubs } });
    expect(wrapper.text()).toContain(`發文字號：${doc.getFullId()}`);
    expect(wrapper.text()).toContain('發文日期：');
    expect(wrapper.text()).not.toContain('中華民國');
  });

  it('says 尚未發布 for a draft', () => {
    const doc = makeDocument({ type: DocumentType.CourtReviewReport1, published: false, publishedAt: null });
    const wrapper = mount(DocumentCourtReviewReport, { props: { doc }, global: { stubs } });
    expect(wrapper.text()).toContain('發文日期：尚未發布');
  });
});

describe('DocumentOrderAnnouncement', () => {
  it.each([
    ['令', DocumentType.Order],
    ['公告', DocumentType.Announcement],
  ] as const)('titles it "<issuer> %s"', (titleSuffix, type) => {
    const doc = makeDocument({ type, fromSpecific: DocumentSpecificIdentity.Chairman });
    const wrapper = mount(DocumentOrderAnnouncement, { props: { doc, titleSuffix }, global: { stubs } });
    expect(headings(wrapper)).toEqual(['臺北市立建國中學班聯會', `${DocumentSpecificIdentity.Chairman.translation} ${titleSuffix}`]);
  });

  it('signs with the issuer, the signer and the date in the Republic-of-China era', () => {
    const doc = makeDocument({ fromName: '王小明', publishedAt: new Date(2025, 8, 2) });
    const wrapper = mount(DocumentOrderAnnouncement, { props: { doc, titleSuffix: '公告' }, global: { stubs } });
    expect(wrapper.text()).toContain('王小明');
    expect(wrapper.text()).toContain('中華民國 114 年 9 月 2 日');
  });

  it('leaves the date line out for a draft', () => {
    const doc = makeDocument({ published: false, publishedAt: null });
    const wrapper = mount(DocumentOrderAnnouncement, { props: { doc, titleSuffix: '令' }, global: { stubs } });
    expect(wrapper.text()).toContain('發文日期：尚未發布');
    expect(wrapper.text()).not.toContain('中華民國');
  });
});
