if (new URLSearchParams(location.search).has('shared')) {
  void import('./main');
} else {
  // @ts-expect-error Historical prototype is intentionally isolated.
  void import('./start.js');
}
