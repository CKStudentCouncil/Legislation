import { describe, expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ googleapis: false }));

// googleapis is ~117 MiB resident and every function loads the same bundle, so it must be loaded by the upload that needs it, not by the module.
vi.mock('googleapis', () => {
  loaded.googleapis = true;
  return { google: {} };
});

// The export names are the deployed functions' identities: a name that disappears from here is deleted from production by the next deploy
// (which then needs the workflow's `force` input), and a renamed one is a new function that nothing calls. This list is that contract.
const DEPLOYED = [
  'addUser',
  'confirmGazetteSubscription',
  'deleteUser',
  'editUser',
  'gazetteDaily',
  'gazetteOneClick',
  'generateDocumentId',
  'getAllUsers',
  'listDocumentHistory',
  'lookupUsersByEmail',
  'manageGazette',
  'mcp',
  'notifyDocumentAccess',
  'publishDocument',
  'recordDocumentHistory',
  'resolveAmendmentRequest',
  'revertDocument',
  'sitemap',
  'submitAmendmentRequest',
  'subscribeGazette',
  'unsubscribeGazette',
  'updateLegislationIdCache',
  'uploadAttachment',
];

describe('functions/src/index.ts', () => {
  it('exports exactly the deployed functions', async () => {
    const index = (await import('../src/index')) as Record<string, unknown>;
    expect(Object.keys(index).sort()).toEqual(DEPLOYED);
    for (const name of DEPLOYED) expect(typeof index[name], name).toBe('function');
  });

  it('does not load googleapis when it loads', async () => {
    await import('../src/index');
    expect(loaded.googleapis).toBe(false);
  });
});
