if (import.meta.env.DEV && new URLSearchParams(location.search).has('legacy')) {
  // @ts-expect-error The historical JS prototype stays outside the production graph.
  void import('./start.js');
} else {
  void import('./main');
}
