import assert from 'node:assert/strict';
import { createDraftGuard } from '../public/creator/draft-guard.js';

const browser = new EventTarget();
const draft = createDraftGuard(browser);
function fireBeforeUnload() {
  const event = new Event('beforeunload', { cancelable: true });
  let legacyValue;
  Object.defineProperty(event, 'returnValue', { set(value) { legacyValue = value; } });
  browser.dispatchEvent(event);
  return { canceled: event.defaultPrevented, legacyValue };
}

assert.equal(fireBeforeUnload().canceled, false, 'Saved forms allow browser navigation');
draft.setDirty(true);
assert.equal(draft.dirty, true);
assert.deepEqual(fireBeforeUnload(), { canceled: true, legacyValue: '' }, 'Dirty forms request the browser warning for refresh or history navigation');
draft.allowNavigation();
assert.equal(fireBeforeUnload().canceled, false, 'An explicitly approved navigation does not ask twice');
browser.dispatchEvent(new Event('pageshow'));
assert.equal(fireBeforeUnload().canceled, true, 'Restoring a dirty page re-enables the warning');
draft.setDirty(false);
assert.equal(draft.dirty, false);
assert.equal(fireBeforeUnload().canceled, false, 'A successful save removes the warning');
console.log('Browser navigation guard passed: clean, dirty, explicit leave, history restore, and save.');
