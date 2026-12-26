import { ssrContextKey, createSSRApp } from 'vue';
import { createServerRootMixin as upstreamCreateServerRootMixin } from 'vue-instantsearch/vue3/es';

function defaultCloneComponent(componentInstance: any, { mixins = [] }: { mixins?: any[] } = {}) {
  const options = {
    serverPrefetch: undefined,
    fetch: undefined,
    _base: undefined,
    name: 'ais-ssr-root-component',
  } as any;

  const appOptions = Object.assign({}, componentInstance.$options, options);
  appOptions.mixins = [...mixins, ...(appOptions.mixins || [])];
  const app: any = createSSRApp(appOptions);

  // The clone is its own Vue app, so it starts with an empty component registry and no
  // plugins. Without this, every globally registered component fails to resolve — for us
  // that is all of Quasar, and since <ais-instant-search-ssr> sits inside <q-page>, an
  // unresolved q-page renders no children, the ais-* widgets never register, and
  // findResultsState() resolves with {} (no results to render or serialize).
  // Inheriting the real app's context makes the clone render the same tree.
  const parentInstance = componentInstance.$ ?? componentInstance._;
  const parentContext = parentInstance?.appContext;
  if (parentContext) {
    const cloneContext = app._context;
    Object.assign(cloneContext.components, parentContext.components);
    Object.assign(cloneContext.directives, parentContext.directives);
    Object.assign(cloneContext.config.globalProperties, parentContext.config.globalProperties);
    // Inherit the *component instance's* provides, not just the app's: the clone renders
    // this page as a root, without its layout ancestors, so it still needs the keys
    // QLayout/QPageContainer provide or <q-page> renders nothing and takes the ais-*
    // widgets down with it. Prototype chain rather than a copy, so the clone cannot
    // write back into the real app's provides.
    cloneContext.provides = Object.create(parentInstance.provides ?? parentContext.provides);
    // renderToString() hands the clone its own SSR context through app.provide(), deliberately
    // shadowing the inherited one — but provide() warns in dev about any key already reachable
    // through that prototype chain, so every render logged "App already provides property with
    // key Symbol(v-scx)". Shadowing is the point here, so write that one key in place quietly.
    const cloneApp = app;
    const provide = cloneApp.provide;
    cloneApp.provide = (key: any, value: any) => {
      if (key !== ssrContextKey) return provide.call(cloneApp, key, value);
      cloneContext.provides[key] = value;
      return cloneApp;
    };
  } else {
    // Fallback to upstream's behaviour when there is no context to inherit from.
    // Re-installing these on top of an inherited context would only re-register
    // RouterLink/RouterView and re-provide keys the clone already has.
    if (componentInstance.$router) {
      app.use(componentInstance.$router);
    }
    if (componentInstance.$store) {
      app.use(componentInstance.$store);
    }
    if (componentInstance.$i18n) {
      app.use(componentInstance.$i18n);
    }
  }

  // https://stackoverflow.com/a/48195006/3185307
  app.$slots = componentInstance.$slots;
  app.$root = componentInstance.$root;
  return app;
}

interface InstantSearchOptions {
  searchClient?: any;
  indexName?: string;
}

/**
 * vue-instantsearch's own server root mixin, with the one part of it we replace: how the page is
 * cloned for the SSR search pass (see above). Everything else — findResultsState, hydrate,
 * the injected instance — is upstream's.
 *
 * One thing upstream expects of the clone: its created() hook starts the search through
 * `this.instantsearch`. An Options API page has that from the mixin's data(), but a <script setup>
 * page shows `this` none of its bindings, so the clone is given the instance here. Without it the
 * search fails and the server renders a list with no laws (test/unit/legislation-page-ssr.test.ts).
 */
export function createServerRootMixin(instantSearchOptions: InstantSearchOptions = {}) {
  const rootMixin = upstreamCreateServerRootMixin({
    ...instantSearchOptions,
    $cloneComponent: (componentInstance: any, { mixins = [] }: { mixins?: any[] } = {}) => {
      const { instantsearch } = rootMixin.data();
      // `computed`, not data(): data() would hand the clone a reactive proxy of the instance.
      const withInstance = { computed: { instantsearch: () => instantsearch } };
      return defaultCloneComponent(componentInstance, { mixins: [withInstance, ...mixins] });
    },
  });
  return rootMixin;
}
