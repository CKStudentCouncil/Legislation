// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DocumentJudicial from 'components/documents/DocumentJudicial.vue';
import { DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { makeDocument } from '../helpers/fixtures.ts';

// One component now stands in for what used to be DocumentCourt and DocumentJudicialCommittee. They differ only in the line under the council's name.
const stubs = { SafeHtml: true, DocumentSeparator: true };
const COUNCIL = '臺北市立建國中學班聯會';

// The lines of the centred heading: the council's name, then what the type adds to it.
function headingLines(type: DocumentType, fromSpecific = DocumentSpecificIdentity.GeneralCourt) {
  const doc = makeDocument({ type, fromSpecific });
  const wrapper = mount(DocumentJudicial, { props: { doc }, global: { stubs } });
  return wrapper
    .find('.text-h4')
    .findAll('div')
    .map((line) => line.text());
}

describe('DocumentJudicial', () => {
  it.each(['CourtIndictment', 'CourtVerdict', 'CourtNotification', 'CourtDocuments', 'CourtScrolls', 'CourtAppeals', 'CourtProsecutions'])(
    'names the issuing court under the council for a %s',
    (key) => {
      expect(headingLines(DocumentType.VALUES[key]!)).toEqual([COUNCIL, DocumentSpecificIdentity.GeneralCourt.translation]);
    },
  );

  it('says what a judicial committee decision is, not who issued it', () => {
    expect(headingLines(DocumentType.JudicialCommitteeDecision, DocumentSpecificIdentity.JudicialCommitteeChairman)).toEqual([COUNCIL, '評議委員會 決議文']);
  });

  it('names the issuer of a judicial committee explanation', () => {
    expect(headingLines(DocumentType.JudicialCommitteeExplanation, DocumentSpecificIdentity.JudicialCommittee)).toEqual([
      COUNCIL,
      DocumentSpecificIdentity.JudicialCommittee.translation,
    ]);
  });

  it('adds no second line for a type of neither side (it is not routed here, but must not render a blank one)', () => {
    expect(headingLines(DocumentType.Announcement)).toEqual([COUNCIL]);
  });

  it('shows the full ID on the right, between the heading and the body', () => {
    const doc = makeDocument({ type: DocumentType.CourtVerdict });
    const wrapper = mount(DocumentJudicial, { props: { doc }, global: { stubs } });
    expect(wrapper.find('.text-right').text()).toBe(doc.getFullId());
  });

  it('says it is loading when it has no document yet', () => {
    const wrapper = mount(DocumentJudicial, { props: { doc: null as never }, global: { stubs } });
    expect(wrapper.text()).toContain('載入中');
  });
});
