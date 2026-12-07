import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getApproverRoleForCategory, hasScriptScheme, parseAmendmentContent, toFirebaseContent } from '../src/amendment-parse';
import { ContentType, DocumentSpecificIdentity, LegislationCategory } from '../../src/ts/models';

const rules = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');

/** The `match /amendmentRequests` block of firestore.rules. */
const amendmentRulesBlock = (() => {
  const start = rules.indexOf('match /amendmentRequests/');
  expect(start).toBeGreaterThan(0);
  return rules.slice(start);
})();

/** What `isCategoryApprover()` in firestore.rules makes of a stored categoryId, read from the rules text itself. */
function rulesApproverFor(category: string | undefined): string | undefined {
  const fn = /function isCategoryApprover\(\) \{([\s\S]*?)\n\s*\}/.exec(amendmentRulesBlock)![1];
  const explicit = new Map([...fn.matchAll(/category == '(\w+)' && hasRole\('(\w+)'\)/g)].map((m) => [m[1], m[2]]));
  const fallback = /((?:category != '\w+' && )+)hasRole\('(\w+)'\)/.exec(fn)!;
  const excluded = [...fallback[1].matchAll(/category != '(\w+)'/g)].map((m) => m[1]);
  const key = category ?? '';
  if (explicit.has(key)) return explicit.get(key);
  return excluded.includes(key) ? undefined : fallback[2];
}

describe('getApproverRoleForCategory', () => {
  it('maps StudentCouncilOrder to Speaker, JudicialCommitteeOrder to JudicialCommitteeChairman, VotingCommitteeOrder to ElectoralCommitteeChairman', () => {
    expect(getApproverRoleForCategory('StudentCouncilOrder')).toBe('Speaker');
    expect(getApproverRoleForCategory('JudicialCommitteeOrder')).toBe('JudicialCommitteeChairman');
    expect(getApproverRoleForCategory('VotingCommitteeOrder')).toBe('ElectoralCommitteeChairman');
  });

  it('maps every other category to Chairman', () => {
    for (const category of ['Constitution', 'Chairman', 'ExecutiveDepartment', 'StudentCouncil', 'JudicialCommittee', 'ExecutiveOrder']) {
      expect(getApproverRoleForCategory(category)).toBe('Chairman');
    }
  });

  it('falls to Chairman for an unknown, empty or missing category, as the rules do', () => {
    for (const category of [
      'Bogus',
      '',
      'constructor',
      '__proto__',
      'studentcouncilorder',
      undefined as unknown as string,
      null as unknown as string,
    ]) {
      expect(getApproverRoleForCategory(category)).toBe('Chairman');
    }
  });

  it('answers a role key that exists in DocumentSpecificIdentity for every category (the mail looks its title up there)', () => {
    for (const category of Object.keys(LegislationCategory.VALUES)) {
      expect(DocumentSpecificIdentity.VALUES[getApproverRoleForCategory(category)]).toBeDefined();
    }
  });

  it('agrees with isCategoryApprover() in firestore.rules for every category, and for ones that do not exist', () => {
    const categories = [...Object.keys(LegislationCategory.VALUES), 'Bogus', '', 'constructor'];
    for (const category of categories)
      expect(getApproverRoleForCategory(category), `category ${JSON.stringify(category)}`).toBe(rulesApproverFor(category));
    expect(getApproverRoleForCategory(undefined as unknown as string)).toBe(rulesApproverFor(undefined));
  });

  it('the rules text still has the shape this test reads (three explicit categories, a Chairman fallback excluding them)', () => {
    const fn = /function isCategoryApprover\(\) \{([\s\S]*?)\n\s*\}/.exec(amendmentRulesBlock)![1];
    expect([...fn.matchAll(/category == '(\w+)' && hasRole\('(\w+)'\)/g)].map((m) => `${m[1]}:${m[2]}`)).toEqual([
      'StudentCouncilOrder:Speaker',
      'JudicialCommitteeOrder:JudicialCommitteeChairman',
      'VotingCommitteeOrder:ElectoralCommitteeChairman',
    ]);
    expect(rulesApproverFor('Constitution')).toBe('Chairman');
    expect(rulesApproverFor('VotingCommitteeOrder')).toBe('ElectoralCommitteeChairman');
  });

  it('every approver role is allowed to read a request by the rules (the review page needs it)', () => {
    const read = /allow read: if isSignedIn\(\) && \(([\s\S]*?)\);/.exec(amendmentRulesBlock)![1];
    const readers = [...read.matchAll(/hasRole\('(\w+)'\)/g)].map((m) => m[1]);
    for (const category of Object.keys(LegislationCategory.VALUES)) expect(readers).toContain(getApproverRoleForCategory(category));
  });
});

describe('hasScriptScheme', () => {
  it('is true for javascript:, vbscript: and data:, in any case', () => {
    for (const url of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'vbscript:msgbox(1)',
      'VBScript:x',
      'data:text/html,<script>alert(1)</script>',
      'DATA:text/plain,x',
    ]) {
      expect(hasScriptScheme(url), url).toBe(true);
    }
  });

  it('reads the scheme the way a URL parser does: leading control characters and spaces are skipped, tab/CR/LF are ignored anywhere', () => {
    for (const url of [
      ' javascript:alert(1)',
      '\u0001javascript:alert(1)',
      '\u0000\u001f javascript:x',
      '\tjavascript:x',
      '\njavascript:x',
      'java\nscript:alert(1)',
      'java\tscript:x',
      'jav\r\nascript:x',
      ' \t\n data:text/html,x',
    ]) {
      expect(hasScriptScheme(url), JSON.stringify(url)).toBe(true);
    }
  });

  it('is false for ordinary links and text', () => {
    for (const url of [
      'https://law.cksc.tw/document/x',
      'http://example.com',
      'mailto:a@x.com',
      'ftp://example.com',
      'tel:123',
      '/legislation/CO001',
      '//example.com',
      '決議第5號',
      '',
      'x-javascript:alert(1)',
      'javascript',
      'https://example.com/?next=javascript:alert(1)',
    ]) {
      expect(hasScriptScheme(url), JSON.stringify(url)).toBe(false);
    }
  });

  it('is false where a parser would not see a scheme at all (a space inside it, a NUL, full-width letters, an entity)', () => {
    for (const url of ['java script:alert(1)', 'javascript\u0000:alert(1)', 'ｊavascript:alert(1)', 'javascript&colon;alert(1)', '1javascript:x']) {
      expect(hasScriptScheme(url), JSON.stringify(url)).toBe(false);
    }
  });

  it('only looks at the beginning: a script scheme later in the text does not count', () => {
    expect(hasScriptScheme('see javascript:alert(1)')).toBe(false);
  });
});

describe('toFirebaseContent', () => {
  it('accepts a type as the key or as the ContentType object, and writes the key', () => {
    expect(toFirebaseContent({ title: 't', type: 'Clause' }, 3).type).toBe('Clause');
    expect(toFirebaseContent({ title: 't', type: ContentType.Chapter }, 3).type).toBe('Chapter');
    expect(toFirebaseContent({ title: 't', type: { firebase: 'Section', translation: '節' } }, 3).type).toBe('Section');
  });

  it('takes the index from its argument, whatever the clause says', () => {
    expect(toFirebaseContent({ title: 't', type: 'Clause', index: 99 }, 4).index).toBe(4);
  });

  it('defaults title and subtitle to the empty string', () => {
    expect(toFirebaseContent({ type: 'Clause' }, 0)).toEqual({ title: '', subtitle: '', type: 'Clause', index: 0 });
  });

  it('keeps content, deleted, frozenBy and resolutionUrls only when they are set', () => {
    expect(toFirebaseContent({ title: 't', type: 'Clause', content: '', deleted: false, frozenBy: '' }, 0)).toEqual({
      title: 't',
      subtitle: '',
      type: 'Clause',
      index: 0,
    });
    expect(
      toFirebaseContent(
        { title: 't', type: 'Clause', content: 'c', deleted: true, frozenBy: 'x', resolutionUrls: [{ title: 'a', url: 'https://u' }] },
        0,
      ),
    ).toEqual({
      title: 't',
      subtitle: '',
      type: 'Clause',
      index: 0,
      content: 'c',
      deleted: true,
      frozenBy: 'x',
      resolutionUrls: [{ title: 'a', url: 'https://u' }],
    });
    // An empty list is still a list.
    expect(toFirebaseContent({ title: 't', type: 'Clause', resolutionUrls: [] }, 0).resolutionUrls).toEqual([]);
  });

  it('drops everything else a petitioner sent', () => {
    expect(Object.keys(toFirebaseContent({ title: 't', type: 'Clause', authorEmail: 'x', extra: 1 }, 0)).sort()).toEqual([
      'index',
      'subtitle',
      'title',
      'type',
    ]);
  });
});

/* ---------- parseAmendmentContent ---------- */

const live = [
  { index: 0, type: 'Chapter', title: '第一章', subtitle: '總則' },
  {
    index: 1,
    type: 'Clause',
    title: '第 1 條',
    subtitle: '',
    content: '原文一',
    frozenBy: '決議',
    resolutionUrls: [{ title: 'r', url: 'https://r' }],
  },
  { index: 2, type: 'Clause', title: '第 2 條', subtitle: '名', content: '原文二', deleted: true },
  { index: 3, type: 'Bogus', title: '怪', subtitle: '' },
];

const clauseType = (key: string) => {
  const t = (ContentType.VALUES as Record<string, ContentType>)[key];
  return { firebase: t.firebase, translation: t.translation, arabicOrdinal: t.arabicOrdinal };
};

function failure(fn: () => unknown): { code: string; message: string } {
  try {
    fn();
  } catch (error) {
    const e = error as { code: string; message: string };
    return { code: e.code, message: e.message };
  }
  throw new Error('did not throw');
}

describe('parseAmendmentContent: a full amendment', () => {
  it('rebuilds each clause from the fields a petition may carry, indexed by position', () => {
    const out = parseAmendmentContent(
      {
        amendmentType: 'full',
        fullContent: [
          { type: 'Chapter', title: '第一章', index: 99, authorEmail: 'x' },
          { type: { firebase: 'Clause', translation: 'ignored' }, title: '第 1 條', subtitle: '名', content: '內文', deleted: true, extra: 1 },
          { type: 'Clause', frozenBy: '決議', resolutionUrls: [{ title: 't', url: 'https://u', extra: 1 }] },
        ],
      },
      live,
      false,
    );
    expect(out).toEqual({
      amendmentType: 'full',
      partialContent: null,
      fullContent: [
        { type: clauseType('Chapter'), title: '第一章', subtitle: '', index: 0 },
        { type: clauseType('Clause'), title: '第 1 條', subtitle: '名', content: '內文', deleted: true, index: 1 },
        { type: clauseType('Clause'), title: '', subtitle: '', frozenBy: '決議', resolutionUrls: [{ title: 't', url: 'https://u' }], index: 2 },
      ],
    });
  });

  it('is invalid-argument when fullContent is not a list, failed-precondition when the request is a stored one', () => {
    expect(failure(() => parseAmendmentContent({ amendmentType: 'full' }, live, false))).toEqual({
      code: 'invalid-argument',
      message: 'A full amendment needs fullContent.',
    });
    expect(failure(() => parseAmendmentContent({ amendmentType: 'full', fullContent: 'x' }, live, true))).toEqual({
      code: 'failed-precondition',
      message: 'A full amendment needs fullContent.',
    });
  });

  it('refuses a clause that is not an object, has no or an unknown type, or has a field of the wrong type', () => {
    const bad = [
      null,
      'x',
      5,
      [],
      {},
      { type: 'Bogus' },
      { type: 'constructor' },
      { type: '__proto__' },
      { type: 5 },
      { type: 'Clause', title: 5 },
      { type: 'Clause', subtitle: [] },
      { type: 'Clause', content: {} },
      { type: 'Clause', deleted: 'yes' },
    ];
    for (const clause of bad) {
      expect(failure(() => parseAmendmentContent({ amendmentType: 'full', fullContent: [{ type: 'Clause' }, clause] }, live, false))).toEqual({
        code: 'invalid-argument',
        message: 'Invalid clause at position 2.',
      });
    }
  });

  it('treats null fields as absent', () => {
    const out = parseAmendmentContent(
      { amendmentType: 'full', fullContent: [{ type: 'Clause', title: null, content: null, deleted: null }] },
      live,
      false,
    );
    expect(out.fullContent).toEqual([{ type: clauseType('Clause'), title: '', subtitle: '', index: 0 }]);
  });

  it('keeps frozenBy and resolution URLs, but drops a script-capable scheme, a non-string and a malformed entry', () => {
    const out = parseAmendmentContent(
      {
        amendmentType: 'full',
        fullContent: [
          {
            type: 'Clause',
            frozenBy: 'javascript:alert(1)',
            resolutionUrls: [
              { title: 'ok', url: 'https://law.cksc.tw/x' },
              { title: 'bad', url: 'javascript:alert(1)' },
              { title: 'bad2', url: ' \tJaVaScRiPt:alert(1)' },
              { title: 'data', url: 'data:text/html,x' },
              { title: 5, url: 'https://x' },
              { title: 'no url' },
              { url: 'https://nope' },
              'junk',
              null,
              { title: 'rel', url: '/document/x' },
            ],
          },
          { type: 'Clause', frozenBy: 7 },
          { type: 'Clause', frozenBy: '決議第5號', resolutionUrls: 'nope' },
        ],
      },
      live,
      false,
    );
    const [a, b, c] = out.fullContent!;
    expect(a.frozenBy).toBeUndefined();
    expect(a.resolutionUrls).toEqual([
      { title: 'ok', url: 'https://law.cksc.tw/x' },
      { title: 'rel', url: '/document/x' },
    ]);
    expect('frozenBy' in b).toBe(false);
    expect(c.frozenBy).toBe('決議第5號');
    expect('resolutionUrls' in c).toBe(false);
  });

  it('accepts an empty list', () => {
    expect(parseAmendmentContent({ amendmentType: 'full', fullContent: [] }, live, false)).toEqual({
      amendmentType: 'full',
      partialContent: null,
      fullContent: [],
    });
  });
});

describe('parseAmendmentContent: the amendment type', () => {
  it('needs partial or full with the matching content', () => {
    const message = 'The amendment type must be partial or full, with the matching content.';
    for (const data of [
      {},
      { amendmentType: 'other' },
      { amendmentType: 'partial' },
      { amendmentType: 'partial', partialContent: 'x' },
      { amendmentType: 'partial', fullContent: [] },
    ]) {
      expect(failure(() => parseAmendmentContent(data, live, false))).toEqual({ code: 'invalid-argument', message });
      expect(failure(() => parseAmendmentContent(data, live, true)).code).toBe('failed-precondition');
    }
  });
});

describe('parseAmendmentContent: a partial amendment', () => {
  const partial = (partialContent: unknown[], stored = false) => parseAmendmentContent({ amendmentType: 'partial', partialContent }, live, stored);

  it('rebuilds an added clause with the type required and title/subtitle defaulted', () => {
    const out = partial([
      { id: 'c1', status: 'added', comment: '新增', current: { type: 'Clause', content: '新條文', index: 50, authorEmail: 'x' } },
    ]);
    expect(out).toEqual({
      amendmentType: 'partial',
      fullContent: null,
      partialContent: [
        { id: 'c1', status: 'added', comment: '新增', current: { type: clauseType('Clause'), title: '', subtitle: '', content: '新條文' } },
      ],
    });
  });

  it('defaults the id to the position and the comment to the empty string', () => {
    const out = partial([
      { status: 'added', current: { type: 'Clause' } },
      { id: 5, comment: 5, status: 'added', current: { type: 'Clause' } },
    ]);
    expect(out.partialContent!.map((c) => [c.id, c.comment])).toEqual([
      ['0', ''],
      ['1', ''],
    ]);
  });

  it('refuses an added clause without a valid current', () => {
    for (const current of [undefined, null, {}, { title: 't' }, { type: 'Bogus' }, 'x']) {
      expect(failure(() => partial([{ status: 'added', current }]))).toEqual({ code: 'invalid-argument', message: 'Invalid clause in change 1.' });
    }
  });

  it('refuses a change that is not an object or has a status other than added/modified/deleted', () => {
    expect(failure(() => partial([null]))).toEqual({ code: 'invalid-argument', message: 'Invalid change 1.' });
    expect(failure(() => partial([{ status: 'added', current: { type: 'Clause' } }, 'x']))).toEqual({
      code: 'invalid-argument',
      message: 'Invalid change 2.',
    });
    expect(failure(() => partial([{ status: 'weird' }]))).toEqual({ code: 'invalid-argument', message: 'Change 1 has an unsupported status.' });
    expect(failure(() => partial([{}]))).toEqual({ code: 'invalid-argument', message: 'Change 1 has an unsupported status.' });
  });

  it('rows marked unchanged are skipped in a stored request and refused in a fresh petition', () => {
    expect(partial([{ status: 'unchanged' }], true).partialContent).toEqual([]);
    expect(failure(() => partial([{ status: 'unchanged' }], false)).message).toBe('Change 1 has an unsupported status.');
  });

  it('a modified clause shows the LIVE clause as the current text and merges the fields of the petition over it', () => {
    const out = partial([
      { status: 'modified', originalContent: { index: 1, title: 'forged', content: 'forged' }, current: { type: 'Clause', content: '新文' } },
    ]);
    expect(out.partialContent).toEqual([
      {
        id: '0',
        status: 'modified',
        comment: '',
        originalIndex: 1,
        originalContent: { index: 1, type: clauseType('Clause'), title: '第 1 條', subtitle: '', deleted: false, content: '原文一' },
        current: { type: clauseType('Clause'), title: '第 1 條', subtitle: '', deleted: false, content: '新文' },
      },
    ]);
  });

  it('a modified clause never takes frozenBy or resolutionUrls from the petition, and keeps none of the live ones either', () => {
    const out = partial([
      { status: 'modified', originalIndex: 1, current: { frozenBy: 'x', resolutionUrls: [{ title: 'a', url: 'https://u' }], title: '新標題' } },
    ]);
    const { current } = out.partialContent![0];
    expect(current.title).toBe('新標題');
    expect('frozenBy' in current).toBe(false);
    expect('resolutionUrls' in current).toBe(false);
  });

  it('a deleted clause takes everything from the live law and nothing from the petitioner', () => {
    const out = partial([
      { status: 'deleted', comment: '刪', originalContent: { index: 2, content: 'forged' }, current: { content: 'forged', type: 'Chapter' } },
    ]);
    expect(out.partialContent![0]).toEqual({
      id: '0',
      status: 'deleted',
      comment: '刪',
      originalIndex: 2,
      originalContent: { index: 2, type: clauseType('Clause'), title: '第 2 條', subtitle: '名', deleted: true, content: '原文二' },
      current: { type: clauseType('Clause'), title: '第 2 條', subtitle: '名', deleted: true, content: '原文二' },
    });
  });

  it('finds the targeted live clause by originalContent.index, else by originalIndex, and only by an integer', () => {
    expect(partial([{ status: 'deleted', originalIndex: 1 }]).partialContent![0].originalIndex).toBe(1);
    expect(partial([{ status: 'deleted', originalContent: { index: 2 }, originalIndex: 1 }]).partialContent![0].originalIndex).toBe(2);
    for (const target of [
      { originalIndex: '1' },
      { originalIndex: 1.5 },
      { originalIndex: null },
      {},
      { originalContent: {} },
      { originalContent: { index: 'x' } },
    ]) {
      expect(failure(() => partial([{ status: 'deleted', ...target }]))).toEqual({
        code: 'invalid-argument',
        message: 'The clause targeted by change 1 does not exist in the legislation.',
      });
    }
  });

  it('refuses a target that is not in the law, or whose live type is unknown', () => {
    expect(failure(() => partial([{ status: 'deleted', originalIndex: 99 }])).message).toBe(
      'The clause targeted by change 1 does not exist in the legislation.',
    );
    expect(failure(() => partial([{ status: 'deleted', originalIndex: 3 }])).message).toBe('The clause targeted by change 1 has an unknown type.');
  });

  it('refuses a modified clause whose current is malformed, but not a deleted one', () => {
    expect(failure(() => partial([{ status: 'modified', originalIndex: 1, current: { title: 5 } }])).message).toBe('Invalid clause in change 1.');
    expect(failure(() => partial([{ status: 'modified', originalIndex: 1 }])).message).toBe('Invalid clause in change 1.');
    expect(() => partial([{ status: 'deleted', originalIndex: 1, current: { title: 5 } }])).not.toThrow();
  });

  it('a modified clause with an empty current changes nothing: current is the live view', () => {
    const out = partial([{ status: 'modified', originalIndex: 1, current: {} }]);
    expect(out.partialContent![0].current).toEqual({ type: clauseType('Clause'), title: '第 1 條', subtitle: '', deleted: false, content: '原文一' });
  });

  describe('when the request is a stored one (approval)', () => {
    const live1 = { index: 1, type: 'Clause', title: '第 1 條', subtitle: '', content: '原文一' };

    it('is accepted when originalContent still matches the live clause in type, title, subtitle and content', () => {
      expect(() =>
        partial([{ status: 'modified', originalContent: { ...live1, type: { firebase: 'Clause' } }, current: { content: '新' } }], true),
      ).not.toThrow();
      expect(() => partial([{ status: 'deleted', originalContent: live1 }], true)).not.toThrow();
    });

    it('is failed-precondition when the live clause has changed since, or originalContent is missing', () => {
      const stale = { ...live1, content: '舊文' };
      expect(failure(() => partial([{ status: 'modified', originalContent: stale, current: {} }], true))).toEqual({
        code: 'failed-precondition',
        message: 'The clause targeted by change 1 has changed since the request was written. Reject it and ask for a new draft.',
      });
      expect(failure(() => partial([{ status: 'deleted', originalIndex: 1 }], true)).code).toBe('failed-precondition');
      expect(failure(() => partial([{ status: 'deleted', originalContent: { ...live1, title: '第 9 條' } }], true)).code).toBe('failed-precondition');
      expect(failure(() => partial([{ status: 'deleted', originalContent: { ...live1, subtitle: '改' } }], true)).code).toBe('failed-precondition');
      expect(failure(() => partial([{ status: 'deleted', originalContent: { ...live1, type: 'Chapter' } }], true)).code).toBe('failed-precondition');
    });

    it('does not compare a fresh petition against the live clause (the petitioner may have been working from an older copy)', () => {
      expect(() => partial([{ status: 'deleted', originalContent: { index: 1, content: '舊文' } }], false)).not.toThrow();
    });

    it('does not compare added clauses', () => {
      expect(() => partial([{ status: 'added', current: { type: 'Clause' } }], true)).not.toThrow();
    });
  });

  it('numbers the errors by position in the petition, counting skipped rows', () => {
    expect(failure(() => partial([{ status: 'unchanged' }, { status: 'weird' }], true)).message).toBe('Change 2 has an unsupported status.');
  });
});
