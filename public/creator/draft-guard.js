export function createDraftGuard(browser) {
  let dirty = false;
  let approvedNavigation = false;

  function beforeUnload(event) {
    if (!dirty || approvedNavigation) return;
    event.preventDefault();
    event.returnValue = '';
  }

  // Back/forward caches can restore a page that previously allowed a navigation.
  browser.addEventListener('pageshow', () => { approvedNavigation = false; });
  return {
    get dirty() { return dirty; },
    setDirty(value) {
      if (dirty === value) return;
      dirty = value;
      if (dirty) browser.addEventListener('beforeunload', beforeUnload);
      else browser.removeEventListener('beforeunload', beforeUnload);
    },
    allowNavigation() { approvedNavigation = true; },
  };
}
