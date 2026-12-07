import { describe, expect, it } from 'vitest';
import { meetingNoticeTemplate, meetingRecordTemplate } from 'src/ts/template.ts';

// What the editor is handed for a new 會議通知 / 議事錄. The browser repairs unbalanced markup when it loads the text into the editor, which is how a
// stray </div> in the notice went unseen, but the text is also what is stored if nobody touches the document.
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;

describe.each([
  ['meetingNoticeTemplate', meetingNoticeTemplate],
  ['meetingRecordTemplate', meetingRecordTemplate],
])('%s', (_name, template) => {
  it('closes every <div> it opens, and no more', () => {
    const html = template();
    expect(count(html, /<div[\s>]/g)).toBe(count(html, /<\/div>/g));
  });

  it('never closes a <div> before it has opened one', () => {
    let depth = 0;
    for (const [tag] of template().matchAll(/<div[\s>]|<\/div>/g)) {
      depth += tag === '</div>' ? -1 : 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
  });

  it('closes every <font> it opens, and no more', () => {
    const html = template();
    expect(count(html, /<font[\s>]/g)).toBe(count(html, /<\/font>/g));
  });
});

describe('meetingNoticeTemplate', () => {
  it('keeps the blank line before 備註, as a <br> between the numbered items and the note', () => {
    expect(meetingNoticeTemplate()).toContain('<div>二、___案</div><br><div>備註：</div>');
  });
});

describe('meetingRecordTemplate', () => {
  it('lists the sections of a record in order', () => {
    const html = meetingRecordTemplate();
    const at = ['一、開會時間', '二、出席狀況', '三、議案以及決議', '(二) 議案決議'].map((section) => html.indexOf(section));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});
