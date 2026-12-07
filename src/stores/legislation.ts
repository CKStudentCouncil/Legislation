import { acceptHMRUpdate, defineStore } from 'pinia';
import type { Legislation } from 'src/ts/models.ts';
import { canNameDocument, hasOwn } from 'src/ts/shared-utils.ts';

export const useLegislationStore = defineStore('legislation', {
  // Typed as the return type, not `{} as Record<…>`: see the note on DocumentState in stores/document.ts.
  state: (): { legislations: Record<string, Legislation> } => ({
    legislations: {},
  }),
  getters: {
    getLegislation: (state) => {
      return (legislation: string): Legislation | null => {
        // Own entries only. The id is whatever the visitor put in `/legislation/:id`, and `constructor` or `toString` would otherwise
        // resolve through the prototype chain to a built-in function, which the page then rendered as a law and crashed on. The entry is
        // read first so the lookup stays reactive.
        const l = state.legislations[legislation];
        if (!l || !hasOwn(state.legislations, legislation)) return null;
        // A copy with the dates turned back into `Date`s, not the entry itself with them written over: a getter that writes to the state it
        // reads is a write during render (and, on the server, a write into the blob that is about to be serialized). Nothing else is copied
        // deeply, so the clauses are the state's own.
        return {
          ...l,
          history: l.history.map((h) => ({ ...h, amendedAt: new Date(h.amendedAt) })),
          ...(l.addendum ? { addendum: l.addendum.map((a) => ({ ...a, createdAt: new Date(a.createdAt) })) } : {}),
        };
      };
    },
  },
  actions: {
    async loadLegislation(legislation: string): Promise<Legislation | null> {
      if (this.legislations[legislation] && hasOwn(this.legislations, legislation)) return this.legislations[legislation];
      // An id Firestore cannot hold (`__proto__`, `__x__`, anything with a `/`) names no law. Answer it as not found instead of sending it:
      // the read failed with invalid-argument (and a `/` threw before it), which nothing catches, so the render returned 500.
      if (!canNameDocument(legislation)) return null;
      // The Firestore SDK is fetched here, on the first read, and not with the page: a law the server rendered arrives in the serialized state
      // and returned above, so most visits never download it. The read does not depend on being inside a component's setup (see firestoreDb).
      const { readLegislation } = await import('src/ts/legislation-reads.ts');
      const found = await readLegislation(legislation);
      if (found) {
        this.legislations[legislation] = found;
        return this.legislations[legislation];
      } else {
        console.error('No such document!');
        return null;
      }
    },
  },
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useLegislationStore, import.meta.hot));
}
