<template>
  <DocumentMeetingNotice v-if="doc.type.firebase == DocumentType.MeetingNotice.firebase" :doc="doc" />
  <DocumentAdvisory v-else-if="doc.type.firebase == DocumentType.Advisory.firebase" :doc="doc" />
  <DocumentOrderAnnouncement v-else-if="doc.type.firebase == DocumentType.Announcement.firebase" :doc="doc" title-suffix="公告" />
  <DocumentOrderAnnouncement v-else-if="doc.type.firebase == DocumentType.Order.firebase" :doc="doc" title-suffix="令" />
  <DocumentMessage v-else-if="doc.type.firebase == DocumentType.Message.firebase" :doc="doc" />
  <DocumentMeetingRecord v-else-if="doc.type.firebase == DocumentType.Record.firebase" :doc="doc" />
  <!-- Order is load-bearing: the review reports are 'Court…' types too, so they must be matched before the startsWith('Court') catch-all. -->
  <DocumentCourtReviewReport v-else-if="reviewReportTypes.includes(doc.type.firebase)" :doc="doc" />
  <DocumentJudicial v-else-if="doc.type.firebase.startsWith('Court') || doc.type.firebase.startsWith('JudicialCommittee')" :doc="doc" />
  <div v-else>本公文之資料有缺失，請將本公文號回報於管理員：{{ doc.getFullId() }}</div>
</template>

<script setup lang="ts">
import { DocumentType } from 'src/ts/models.ts';
import DocumentMeetingNotice from 'components/documents/DocumentMeetingNotice.vue';
import type * as models from 'src/ts/models.ts';
import DocumentAdvisory from 'components/documents/DocumentAdvisory.vue';
import DocumentOrderAnnouncement from 'components/documents/DocumentOrderAnnouncement.vue';
import DocumentMessage from 'components/documents/DocumentMessage.vue';
import DocumentMeetingRecord from 'components/documents/DocumentMeetingRecord.vue';
import DocumentJudicial from 'components/documents/DocumentJudicial.vue';
import DocumentCourtReviewReport from 'components/documents/DocumentCourtReviewReport.vue';

defineProps<{
  doc: models.Document;
}>();

const reviewReportTypes: string[] = [
  DocumentType.CourtReviewReport1.firebase,
  DocumentType.CourtReviewReport2.firebase,
  DocumentType.CourtReviewReport3.firebase,
];
</script>
