// The entry point of the Cloud Functions: every function is exported from here, and the export's name IS the deployed function's identity.
// Renaming or dropping one deletes it from production on the next deploy (which needs the workflow's `force` input), so the names stay and the
// code lives in the modules below. Every trigger spreads `globalFunctionOptions` (./options).
//
// The Admin SDK is initialised by ./firebase, which each module that needs it imports; nothing here depends on the order of these lines.
export { addUser, deleteUser, editUser, getAllUsers, lookupUsersByEmail } from './users';
export { uploadAttachment } from './drive';
export { publishDocument, notifyDocumentAccess, generateDocumentId } from './documents';
export { sitemap, recordDocumentHistory, updateLegislationIdCache } from './idcache';
export { submitAmendmentRequest, resolveAmendmentRequest } from './amendments';
export { revertDocument, listDocumentHistory } from './history';
export { mcp } from './mcp';
export { subscribeGazette, confirmGazetteSubscription, unsubscribeGazette, gazetteOneClick } from './gazette/subscriptions';
export { manageGazette, gazetteDaily } from './gazette/manage';
