import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/legislation',
    component: () => import('layouts/SSRLayout.vue'),
    children: [
      { path: '', component: () => import('pages/legislation/LegislationPage.vue') },
      { path: ':id', component: () => import('pages/legislation/SingleLegislationPage.vue') },
    ],
  },
  {
    // No SSR for the draft amendment and version comparison pages
    path: '/legislation',
    component: () => import('layouts/MainLayout.vue'),
    children: [
      { path: ':id/compare', component: () => import('pages/legislation/LegislationComparePage.vue'), meta: { keepScroll: true } },
      { path: ':id/amendment', component: () => import('pages/legislation/DraftAmendmentPage.vue') },
      { path: ':id/amendment/submit', component: () => import('pages/legislation/SubmitAmendmentPage.vue') },
    ],
  },
  {
    path: '/manage',
    component: () => import('layouts/MainLayout.vue'),
    children: [
      {
        path: 'legislation',
        children: [
          { path: '', component: () => import('pages/manage/legislation/ManageLegislationPage.vue') },
          { path: ':id', component: () => import('pages/manage/legislation/ManageSingleLegislationPage.vue') },
        ],
      },
      {
        path: 'document',
        children: [
          { path: '', component: () => import('pages/manage/document/ManageDocumentsPage.vue') },
          {
            path: 'from_template',
            component: () => import('pages/manage/document/ManageCreateDocumentFromTemplatePage.vue'),
          },
          { path: ':id', component: () => import('pages/manage/document/ManageSingleDocumentPage.vue') },
        ],
      },
      {
        path: 'accounts',
        children: [
          { path: '', component: () => import('pages/manage/ManageAccountsPage.vue') },
          { path: 'mailing_list', component: () => import('pages/manage/ManageMailingListPage.vue') },
        ],
      },
      {
        path: 'amendments',
        children: [{ path: ':id', component: () => import('pages/manage/amendments/AmendmentReviewPage.vue') }],
      },
      { path: 'gazette', component: () => import('pages/manage/ManageGazettePage.vue') },
    ],
  },
  {
    path: '/document',
    component: () => import('layouts/SSRLayout.vue'),
    children: [
      { path: '', component: () => import('pages/documents/DocumentsPage.vue') },
      { path: ':id', component: () => import('pages/documents/SingleDocumentPage.vue') },
    ],
  },
  {
    path: '/document/judicial',
    component: () => import('layouts/SSRLayout.vue'),
    children: [
      { path: '', component: () => import('pages/documents/judicial/JudicialDocumentsPage.vue') },
      {
        path: 'lawsuit',
        children: [
          { path: '', component: () => import('pages/documents/judicial/JudicialLawsuitPage.vue') },
          { path: ':id', component: () => import('pages/documents/judicial/JudicialSingleLawsuitPage.vue') },
        ],
      },
      { path: 'resolution', component: () => import('pages/documents/judicial/JudicialResolutionPage.vue') },
    ],
  },
  {
    path: '/gazette',
    component: () => import('layouts/SSRLayout.vue'),
    children: [
      { path: '', component: () => import('pages/gazette/GazetteArchivePage.vue') },
      { path: ':period', component: () => import('pages/gazette/GazetteIssuePage.vue') },
    ],
  },
  {
    // Where the links in the gazette's letters land. No SSR: they act for one reader, on a secret in the address.
    path: '/gazette',
    component: () => import('layouts/MainLayout.vue'),
    children: [
      { path: 'confirm', component: () => import('pages/gazette/GazetteLinkPage.vue'), meta: { gazetteAction: 'confirm' } },
      { path: 'unsubscribe', component: () => import('pages/gazette/GazetteLinkPage.vue'), meta: { gazetteAction: 'unsubscribe' } },
    ],
  },
  {
    path: '/about',
    component: () => import('layouts/SSRLayout.vue'),
    children: [{ path: '', component: () => import('pages/AboutPage.vue') }],
  },
  {
    path: '/',
    component: () => import('layouts/SSRLayout.vue'),
    children: [{ path: '', component: () => import('pages/legislation/LegislationPage.vue') }],
  },

  // Always leave this as last one,
  // but you can also remove it
  {
    path: '/:catchAll(.*)*',
    component: () => import('pages/ErrorNotFound.vue'),
  },
];

export default routes;
