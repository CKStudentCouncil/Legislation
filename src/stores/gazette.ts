import { acceptHMRUpdate, defineStore } from 'pinia';
import { isPeriod, issueSummary } from 'src/ts/gazette.ts';
import type { GazetteIssue } from 'src/ts/gazette.ts';

// Loaded on the first read, so that a page the server rendered brings no Firestore SDK with it (see stores/document.ts).
const reads = () => import('src/ts/gazette-reads.ts');

/** What the archive says of an issue. The issues themselves stay out of the page's serialized state. */
export interface IssueListing {
  period: string;
  summary: string;
}

export interface IssuePage {
  /** null when there is no issue for that month. */
  issue: GazetteIssue | null;
  previous: string | null;
  next: string | null;
}

interface GazetteState {
  /** null until it has been read. */
  archive: IssueListing[] | null;
  /** Keyed by period, which is validated before it gets here (the route's `:period` is whatever the visitor typed). */
  pages: Record<string, IssuePage>;
}

export const useGazetteStore = defineStore('gazette', {
  state: (): GazetteState => ({ archive: null, pages: {} }),
  getters: {
    getPage: (state) => {
      return (period: string): IssuePage | null => {
        if (!isPeriod(period)) return { issue: null, previous: null, next: null };
        return state.pages[period] ?? null;
      };
    },
  },
  actions: {
    async loadArchive() {
      this.archive ??= (await (await reads()).readIssues()).map((issue) => ({ period: issue.period, summary: issueSummary(issue) }));
    },
    async loadPage(period: string) {
      if (!isPeriod(period) || this.pages[period]) return;
      const { readIssue, readNeighbours } = await reads();
      const [issue, neighbours] = await Promise.all([readIssue(period), readNeighbours(period)]);
      this.pages[period] = { issue, ...neighbours };
    },
  },
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useGazetteStore, import.meta.hot));
}
