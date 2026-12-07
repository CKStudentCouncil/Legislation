// Drafting a 公文 from a template (ManageCreateDocumentFromTemplatePage): what text counts as one, and how its fields land on a new document.
import type { Document } from './models.ts';
import { DocumentConfidentiality, DocumentSpecificIdentity, DocumentType } from './models.ts';

/** What a template is: a flat object of strings and string lists, keyed by `Document` field. */
export type TemplateContent = Record<string, string>;

// The only keys a template may set: the document's content and classification. Everything else is ignored, notably the owner (authorEmail),
// the viewer/editor/manager grants (viewers, viewerEmails, editor*, manager*), the published state and the ID (idNumber). firestore.rules keeps
// the owner and the grants for the document's owner/managers, and create() writes whatever it is handed with setDoc, so a hostile template could
// otherwise take over the new document, publish it, or overwrite an existing document by naming its ID. An allow-list also drops unknown keys
// and '__proto__' (which would re-parent `adding` and let an inherited idNumber slip past the filter).
export const TEMPLATE_KEYS: ReadonlySet<string> = new Set<string>([
  'reign',
  'subject',
  'location',
  'fromSpecific',
  'fromName',
  'secretarySpecific',
  'secretaryName',
  'toSpecific',
  'toOther',
  'ccSpecific',
  'ccOther',
  'type',
  'content',
  'attachments',
  'confidentiality',
  'declassifyAt',
  'meetingTime',
  'prosecutionId',
  'plaintiff',
  'Defendant',
  'AbsentMeeting1',
  'AbsentMeeting2',
  'AbsentMeeting3',
]);

/**
 * Reads template text pasted by a person: `'not-a-template'` when it does not begin with `{` (they copied something else), `'invalid'` when
 * it begins like one but is not JSON or not an object, else the parsed object.
 */
export function parseTemplateText(text: string): TemplateContent | 'not-a-template' | 'invalid' {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return 'not-a-template';
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as TemplateContent) : 'invalid';
  } catch {
    return 'invalid';
  }
}

/** A template names something this version of the app has no such thing as. The message is written for the person who pasted it. */
export class TemplateError extends Error {}

/** The enum instance a template's stored key stands for, or a TemplateError: a typo, or a type from a newer deploy, is not worth a half-made document. */
function enumInstance<T>(field: string, registry: Record<string, T>, key: unknown): T {
  const found = typeof key === 'string' && Object.hasOwn(registry, key) ? registry[key] : undefined;
  if (found === undefined) throw new TemplateError(`模板的「${field}」欄位有無法辨識的值：${JSON.stringify(key)}`);
  return found;
}

/**
 * Copies the allowed fields of `content` onto `adding`, turning the stored keys into the app's enum instances and dates. Mutates `adding`, but
 * only once every field has been understood: a TemplateError (an enum key nothing registers) leaves it as it was.
 */
export function applyTemplate(adding: Document, content: TemplateContent): Document {
  const parsed: [string, any][] = [];
  for (const [key, value] of Object.entries(content)) {
    if (!TEMPLATE_KEYS.has(key)) continue;
    let parsedValue: any;
    switch (key) {
      case 'fromSpecific':
      case 'secretarySpecific':
        parsedValue = enumInstance(key, DocumentSpecificIdentity.VALUES, value);
        break;
      case 'toSpecific':
      case 'ccSpecific':
        if (!Array.isArray(value)) throw new TemplateError(`模板的「${key}」欄位應為清單：${JSON.stringify(value)}`);
        parsedValue = (value as unknown[]).map((v) => enumInstance(key, DocumentSpecificIdentity.VALUES, v));
        break;
      case 'type':
        parsedValue = enumInstance(key, DocumentType.VALUES, value);
        break;
      case 'meetingTime':
      case 'declassifyAt':
        parsedValue = new Date(value);
        break;
      case 'confidentiality':
        parsedValue = enumInstance(key, DocumentConfidentiality.VALUES, value);
        break;
      default:
        parsedValue = value;
        break;
    }
    parsed.push([key, parsedValue]);
  }
  for (const [key, parsedValue] of parsed) {
    // @ts-expect-error The key is one of TEMPLATE_KEYS, all of them Document fields; the value was converted for it above.
    adding[key] = parsedValue;
  }
  return adding;
}
