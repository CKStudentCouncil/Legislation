import { describe, expect, it } from 'vitest';
import { applyTemplate, parseTemplateText, TEMPLATE_KEYS, TemplateError } from 'src/ts/document-template.ts';
import type { TemplateContent } from 'src/ts/document-template.ts';
import { DocumentConfidentiality, DocumentSpecificIdentity, DocumentType } from 'src/ts/models.ts';
import { makeDocument } from './helpers/fixtures.ts';

describe('parseTemplateText', () => {
  it('reads a JSON object, whatever whitespace surrounds it', () => {
    expect(parseTemplateText('{"subject":"議事錄"}')).toEqual({ subject: '議事錄' });
    expect(parseTemplateText('  \n{"subject":"議事錄"}\n ')).toEqual({ subject: '議事錄' });
    expect(parseTemplateText('{}')).toEqual({});
  });

  it('says "not a template" for anything that does not begin with a brace, an empty paste included', () => {
    expect(parseTemplateText('')).toBe('not-a-template');
    expect(parseTemplateText('   ')).toBe('not-a-template');
    expect(parseTemplateText('https://law.cksc.tw/')).toBe('not-a-template');
    expect(parseTemplateText('[1, 2]')).toBe('not-a-template');
  });

  it('says "invalid" for something that begins like a template but is not JSON', () => {
    expect(parseTemplateText('{subject: 議事錄}')).toBe('invalid');
    expect(parseTemplateText('{"subject":')).toBe('invalid');
  });
});

describe('applyTemplate', () => {
  it('turns the stored keys into the app’s enum instances and dates', () => {
    const adding = makeDocument({ toSpecific: [], ccSpecific: [] });
    const meetingTime = '2025-10-01T08:00:00.000Z';
    applyTemplate(adding, {
      fromSpecific: DocumentSpecificIdentity.Speaker.firebase,
      secretarySpecific: DocumentSpecificIdentity.Chairman.firebase,
      toSpecific: [DocumentSpecificIdentity.Chairman.firebase, DocumentSpecificIdentity.Speaker.firebase],
      ccSpecific: [DocumentSpecificIdentity.Speaker.firebase],
      type: DocumentType.Record.firebase,
      confidentiality: DocumentConfidentiality.Confidential.firebase,
      meetingTime,
      declassifyAt: '2030-01-01T00:00:00.000Z',
    } as unknown as TemplateContent);

    expect(adding.fromSpecific).toBe(DocumentSpecificIdentity.Speaker);
    expect(adding.secretarySpecific).toBe(DocumentSpecificIdentity.Chairman);
    expect(adding.toSpecific).toEqual([DocumentSpecificIdentity.Chairman, DocumentSpecificIdentity.Speaker]);
    expect(adding.ccSpecific).toEqual([DocumentSpecificIdentity.Speaker]);
    expect(adding.type).toBe(DocumentType.Record);
    expect(adding.confidentiality).toBe(DocumentConfidentiality.Confidential);
    expect(adding.meetingTime).toEqual(new Date(meetingTime));
    expect(adding.declassifyAt).toEqual(new Date('2030-01-01T00:00:00.000Z'));
  });

  it('copies plain fields as they are', () => {
    const adding = makeDocument();
    applyTemplate(adding, { subject: '第三次會議', content: '<p>內容</p>', location: '會議室', reign: '81-1' });
    expect(adding).toMatchObject({ subject: '第三次會議', content: '<p>內容</p>', location: '會議室', reign: '81-1' });
  });

  it('returns the document it was given', () => {
    const adding = makeDocument();
    expect(applyTemplate(adding, {})).toBe(adding);
  });

  // The allow-list is what stops a template someone else wrote from taking over the new document: see the comment on TEMPLATE_KEYS.
  it('ignores every key outside the allow-list: the owner, the grants, the publish state and the ID', () => {
    const adding = makeDocument({ published: false, idNumber: '0801001', authorEmail: 'me@example.com', viewers: [], viewerEmails: [] });
    const before = { ...adding };
    applyTemplate(adding, {
      authorEmail: 'someone.else@example.com',
      published: 'true',
      publishedAt: '2020-01-01T00:00:00.000Z',
      idNumber: '9999999',
      idPrefix: '建班主公字',
      viewers: ['Public'],
      viewerEmails: ['x@example.com'],
      editorEmails: ['x@example.com'],
      managerEmails: ['x@example.com'],
      lastEditedBy: 'x@example.com',
      notAField: 'x',
    } as unknown as TemplateContent);
    expect(adding).toEqual(before);
    expect('notAField' in adding).toBe(false);
  });

  it('cannot be re-parented through a "__proto__" key', () => {
    const adding = makeDocument();
    // JSON.parse makes "__proto__" an own, enumerable key, which is how it would arrive from pasted text.
    const hostile = parseTemplateText('{"__proto__": {"idNumber": "9999999"}, "subject": "ok"}') as TemplateContent;
    expect(Object.keys(hostile)).toContain('__proto__');
    applyTemplate(adding, hostile);
    expect(Object.getPrototypeOf(adding)).toBe(Object.prototype);
    expect(adding.idNumber).toBe('0801001');
    expect(adding.subject).toBe('ok');
  });

  it('allow-lists exactly the fields it says, none of them a key the rules protect', () => {
    for (const protectedKey of ['authorEmail', 'published', 'publishedAt', 'idNumber', 'idPrefix', 'viewers', 'viewerEmails', 'editorEmails', 'managerEmails', 'lastEditedBy', 'createdAt']) {
      expect(TEMPLATE_KEYS.has(protectedKey)).toBe(false);
    }
    expect(TEMPLATE_KEYS.size).toBe(23);
  });

  describe('an enum key nothing registers (a typo, or a type from a newer deploy)', () => {
    it.each<[string, Record<string, unknown>]>([
      ['type', { type: 'NoSuchType' }],
      ['fromSpecific', { fromSpecific: 'NoSuchSender' }],
      ['secretarySpecific', { secretarySpecific: 'NoSuchSender' }],
      ['toSpecific', { toSpecific: [DocumentSpecificIdentity.Chairman.firebase, 'NoSuchRecipient'] }],
      ['ccSpecific', { ccSpecific: ['NoSuchRecipient'] }],
      ['confidentiality', { confidentiality: 'NoSuchLevel' }],
    ])('is refused for %s, with the field named in the message', (field, content) => {
      expect(() => applyTemplate(makeDocument(), content as unknown as TemplateContent)).toThrow(TemplateError);
      expect(() => applyTemplate(makeDocument(), content as unknown as TemplateContent)).toThrow(`「${field}」`);
    });

    it('leaves the document as it was, even when fields before it were fine', () => {
      const adding = makeDocument({ subject: '原本' });
      const before = { ...adding };
      expect(() => applyTemplate(adding, { subject: '範本', type: 'NoSuchType' })).toThrow(TemplateError);
      expect(adding).toEqual(before);
    });

    it('is not fooled by a name that exists on every object', () => {
      expect(() => applyTemplate(makeDocument(), { type: 'constructor' })).toThrow(TemplateError);
      expect(() => applyTemplate(makeDocument(), { fromSpecific: 'toString' })).toThrow(TemplateError);
      expect(() => applyTemplate(makeDocument(), { confidentiality: '__proto__' })).toThrow(TemplateError);
    });

    it('is refused when a list field is not a list, and when a value is not text', () => {
      expect(() => applyTemplate(makeDocument(), { toSpecific: 'Chairman' })).toThrow(TemplateError);
      expect(() => applyTemplate(makeDocument(), { type: 42 } as unknown as TemplateContent)).toThrow(TemplateError);
      expect(() => applyTemplate(makeDocument(), { type: null } as unknown as TemplateContent)).toThrow(TemplateError);
    });
  });
});
