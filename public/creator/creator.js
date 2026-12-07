import { createDraftGuard } from './draft-guard.js';

const form = document.querySelector('[data-draft-form]');

if (form instanceof HTMLFormElement) {
  const state = form.querySelector('[data-save-state]');
  const fields = form.querySelector('.draft-fields');
  const save = form.querySelector('button.primary');
  const summary = document.querySelector('[data-error-summary]');
  const conflict = form.querySelector('[data-conflict]');
  const version = form.elements.namedItem('version');
  const discardDialog = document.querySelector('[data-discard-dialog]');
  const artwork = bindArtwork(form, onEdit);
  const values = () => Object.fromEntries([...new FormData(form)].filter(([key]) => !['version', 'image'].includes(key)));
  let baseline = values();
  const guard = createDraftGuard(window);
  guard.setDirty(form.hasAttribute('data-unsaved'));
  let saving = false;
  let latest;

  function setState(label, kind) {
    state.textContent = label;
    state.className = `save-state ${kind}`;
  }

  function onEdit() {
    if (saving) return;
    guard.setDirty(Boolean(artwork?.hasFile()) || JSON.stringify(values()) !== JSON.stringify(baseline));
    if (guard.dirty) setState('Unsaved changes', 'unsaved');
    else if (!latest) setState('Saved', 'saved');
  }

  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);
  function confirmDiscard({ title, note, action }, proceed) {
    if (!(discardDialog instanceof HTMLDialogElement)) {
      if (window.confirm(note)) proceed();
      return;
    }
    discardDialog.querySelector('h2').textContent = title;
    discardDialog.querySelector('p').textContent = note;
    discardDialog.querySelector('[data-discard-action]').textContent = action;
    discardDialog.returnValue = 'stay';
    discardDialog.addEventListener('close', () => {
      if (discardDialog.returnValue === 'discard') proceed();
    }, { once: true });
    discardDialog.showModal();
  }

  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!guard.dirty || !link || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search && url.hash) return;
    event.preventDefault();
    confirmDiscard({
      title: 'Leave without saving?',
      note: saving ? 'A save is in progress. It may not complete if you leave.' : 'Your unsaved changes on this step will be discarded.',
      action: 'Leave without saving',
    }, () => {
      guard.allowNavigation();
      window.location.assign(url.href);
    });
  });

  function showErrors(message, errors = {}) {
    clearErrors();
    summary.hidden = false;
    summary.querySelector('[data-error-text]').textContent = message;
    const links = summary.querySelector('[data-error-links]');
    for (const [key, issue] of Object.entries(errors)) {
      const field = form.elements.namedItem(key);
      if (!(field instanceof HTMLElement)) continue;
      const id = `${field.id}-client-error`;
      const hint = document.createElement('span');
      hint.id = id;
      hint.className = 'field-error';
      hint.dataset.clientError = '';
      hint.textContent = issue;
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), id].filter(Boolean).join(' '));
      field.dataset.clientInvalid = '';
      const group = field.closest('.field, [data-alt-review]') ?? field.parentElement;
      group.append(hint);
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${field.id}`;
      link.textContent = field.labels?.[0]?.textContent.trim() || key;
      item.append(link, ` — ${issue}`);
      links.append(item);
    }
    links.hidden = !links.childElementCount;
  }

  function clearErrors() {
    summary.hidden = true;
    summary.querySelector('[data-error-links]').replaceChildren();
    for (const field of form.querySelectorAll('[data-client-invalid]')) {
      const id = `${field.id}-client-error`;
      document.getElementById(id)?.remove();
      field.removeAttribute('aria-invalid');
      const descriptions = (field.getAttribute('aria-describedby') ?? '').split(' ').filter((name) => name && name !== id);
      if (descriptions.length) field.setAttribute('aria-describedby', descriptions.join(' '));
      else field.removeAttribute('aria-describedby');
      delete field.dataset.clientInvalid;
    }
  }

  function showConflict(current, submitted) {
    latest = current;
    const list = conflict.querySelector('[data-conflict-values]');
    const compare = document.createElement('dl');
    for (const [name, value] of Object.entries(current.fields)) {
      const field = form.elements.namedItem(name);
      if (!(field instanceof HTMLElement)) continue;
      const attempted = field.type === 'checkbox' ? submitted.has(name) : submitted.get(name) ?? '';
      if (String(attempted) === String(value)) continue;
      const term = document.createElement('dt');
      term.textContent = field.labels?.[0]?.textContent.trim() || name;
      const description = document.createElement('dd');
      const print = (value) => typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value === '' || value == null ? 'Blank' : value);
      description.textContent = `Newer saved version: ${print(value)}\nYour edits: ${print(attempted)}`;
      compare.append(term, description);
    }
    if (artwork && (artwork.hasFile() || artwork.isRemoving() || (current.artworkUrl || '') !== artwork.savedUrl())) {
      const title = document.createElement('dt');
      title.textContent = 'Artwork';
      const detail = document.createElement('dd');
      detail.textContent = current.artworkUrl ? 'The newer draft has saved artwork.' : 'The newer draft has no artwork.';
      if (current.artworkUrl) {
        const image = document.createElement('img');
        image.src = current.artworkUrl;
        image.alt = current.fields.alt;
        detail.append(image);
      }
      compare.append(title, detail);
    }
    if (!compare.childElementCount) {
      const message = document.createElement('p');
      message.textContent = 'No differences in the fields on this step. Another part of the draft may have changed.';
      list.replaceChildren(message);
    } else list.replaceChildren(compare);
    conflict.hidden = false;
    save.disabled = true;
    conflict.focus();
  }

  function setFields(data) {
    for (const [name, value] of Object.entries(data)) {
      const field = form.elements.namedItem(name);
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue;
      if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = String(value);
    }
  }

  form.querySelector('[data-keep-edits]').addEventListener('click', () => {
    if (!latest) return;
    version.value = latest.version;
    artwork?.acceptNewer(latest.artworkUrl, latest.fields.alt);
    latest = undefined;
    conflict.hidden = true;
    save.disabled = false;
    guard.setDirty(true);
    setState('Unsaved changes', 'unsaved');
    summary.hidden = false;
    summary.querySelector('[data-error-text]').textContent = 'Your edits are still here. Save this step to apply them to the newer draft.';
    summary.querySelector('[data-error-links]').hidden = true;
    save.focus();
  });

  form.querySelector('[data-use-saved]').addEventListener('click', () => {
    if (!latest) return;
    confirmDiscard({
      title: 'Use the newer saved draft?',
      note: 'This will replace your unsaved edits on this step with the newer saved values.',
      action: 'Use newer version',
    }, () => {
      version.value = latest.version;
      setFields(latest.fields);
      artwork?.reset(latest.artworkUrl, latest.fields.alt);
      latest = undefined;
      conflict.hidden = true;
      save.disabled = false;
      baseline = values();
      guard.setDirty(false);
      clearErrors();
      setState('Saved · newer draft loaded', 'saved');
      save.focus();
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || latest) return;
    clearErrors();
    const data = new FormData(form);
    saving = true;
    fields.disabled = true;
    save.disabled = true;
    guard.setDirty(true);
    setState('Saving…', 'saving');
    let focus;
    try {
      await artwork?.prepare(data);
      const body = artwork ? data : new URLSearchParams(data);
      const result = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' }, body });
      const payload = await result.json();
      if (!result.ok) {
        if (result.status === 409 && payload.latest) {
          setState('Updated elsewhere', 'unsaved');
          showConflict(payload.latest, data);
          return;
        }
        setState('Save failed', 'failed');
        showErrors(payload.error || 'Could not save. Your edits are still here.', payload.fields);
        focus = summary;
        return;
      }
      version.value = payload.version;
      const editor = JSON.parse(payload.draft_editor || '{}');
      setFields({
        ...editor, ...editor.rsvp, title: payload.draft_title, details: payload.draft_details,
        alt: payload.draft_artwork_alt, rsvpOpen: Boolean(payload.draft_rsvp_open),
      });
      artwork?.reset(payload.draft_artwork_id ? form.action.replace(/invitation$/, `artwork/${payload.draft_artwork_id}`) : '', payload.draft_artwork_alt);
      fields.disabled = false;
      baseline = values();
      guard.setDirty(false);
      setState('Saved', 'saved');
      focus = save;
    } catch (error) {
      setState('Save failed', 'failed');
      showErrors('Could not save. Your edits are still here. Try again.', error.fields);
      focus = summary;
    } finally {
      saving = false;
      fields.disabled = false;
      save.disabled = Boolean(latest);
      focus?.focus();
    }
  });
}

function bindArtwork(form, onEdit) {
  const section = form.querySelector('[data-artwork]');
  if (!section) return null;
  const image = form.elements.namedItem('image');
  const alt = form.elements.namedItem('alt');
  const reviewed = form.elements.namedItem('altReviewed');
  const remove = form.elements.namedItem('removeArtwork');
  const preview = section.querySelector('[data-art-preview]');
  const pickerLabel = section.querySelector('[data-art-picker-label]');
  const state = section.querySelector('[data-art-state]');
  const feedback = section.querySelector('[data-upload-status]');
  const cancel = section.querySelector('[data-cancel-artwork]');
  const removeButton = section.querySelector('[data-remove-artwork]');
  const review = section.querySelector('[data-alt-review]');
  const altField = section.querySelector('[data-alt-field]');
  let savedUrl = section.dataset.savedSrc;
  let savedAlt = section.dataset.savedAlt;
  let priorAlt = alt.value;
  let prepared;
  let objectUrl;
  let needsReview = false;

  function notify(text = '', kind = 'info') {
    feedback.textContent = text;
    feedback.dataset.kind = kind;
    feedback.hidden = !text;
  }

  function showImage(src, description) {
    if (src) preview.src = src;
    else preview.removeAttribute('src');
    preview.alt = description;
    preview.hidden = !src;
    pickerLabel.textContent = prepared ? 'Choose a different image' : src ? 'Replace artwork' : 'Add your artwork';
  }

  function setSavedDisplay() {
    state.textContent = savedUrl ? 'Saved draft artwork' : '';
    showImage(savedUrl, alt.value);
    cancel.hidden = true;
    removeButton.hidden = !savedUrl;
    altField.hidden = !savedUrl;
    review.hidden = true;
    reviewed.checked = false;
    needsReview = false;
  }

  function clearFile() {
    prepared = undefined;
    image.value = '';
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }

  function reset(url, description) {
    savedUrl = url || '';
    savedAlt = description || '';
    clearFile();
    remove.value = '';
    alt.value = savedAlt;
    alt.disabled = false;
    priorAlt = savedAlt;
    notify();
    setSavedDisplay();
  }

  image.addEventListener('change', () => {
    if (!prepared && !remove.value) priorAlt = alt.value;
    if (!image.files?.[0]) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    prepared = prepareImage(image.files[0]);
    const selected = prepared;
    remove.value = '';
    alt.value = '';
    alt.disabled = false;
    reviewed.checked = false;
    needsReview = true;
    review.hidden = false;
    altField.hidden = false;
    cancel.hidden = false;
    cancel.textContent = savedUrl ? 'Cancel replacement' : 'Cancel selection';
    removeButton.hidden = true;
    showImage('', '');
    state.textContent = savedUrl ? 'Unsaved replacement' : 'Unsaved artwork';
    notify('Preparing image…');
    onEdit();
    void selected.then((file) => {
      if (selected !== prepared) return;
      if (!file) {
        notify('This image could not be prepared. Choose another image up to 6 MB.', 'error');
        return;
      }
      objectUrl = URL.createObjectURL(file);
      showImage(objectUrl, 'New artwork. Image description not yet reviewed.');
      notify('Image ready. Review its description, then save.', 'success');
    });
  });

  cancel.addEventListener('click', () => {
    clearFile();
    remove.value = '';
    alt.value = priorAlt;
    alt.disabled = false;
    setSavedDisplay();
    notify();
    onEdit();
    image.focus();
  });

  removeButton.addEventListener('click', () => {
    priorAlt = alt.value;
    clearFile();
    remove.value = 'on';
    alt.value = '';
    alt.disabled = true;
    altField.hidden = true;
    reviewed.checked = false;
    review.hidden = true;
    cancel.hidden = false;
    cancel.textContent = 'Undo removal';
    removeButton.hidden = true;
    showImage('', '');
    state.textContent = 'Removal pending';
    notify('Save the draft to remove this artwork. The live invitation changes only when you publish.');
    onEdit();
    cancel.focus();
  });

  alt.addEventListener('input', () => {
    if (needsReview) {
      reviewed.checked = false;
      preview.alt = 'Image description not yet reviewed.';
    } else preview.alt = alt.value || 'Image description not yet entered.';
  });
  reviewed.addEventListener('change', () => {
    preview.alt = reviewed.checked && alt.value.trim() ? alt.value : 'Image description not yet reviewed.';
  });

  return {
    hasFile: () => Boolean(prepared),
    isRemoving: () => Boolean(remove.value),
    savedUrl: () => savedUrl,
    reset,
    acceptNewer(url, description) {
      const changedImage = savedUrl !== (url || '');
      const editedAlt = alt.value !== savedAlt;
      const attemptedAlt = alt.value;
      savedUrl = url || '';
      savedAlt = description || '';
      priorAlt = savedAlt;
      if (prepared || remove.value) return;
      reset(savedUrl, savedAlt);
      if (!editedAlt || !savedUrl) return;
      alt.value = attemptedAlt;
      if (changedImage) {
        needsReview = true;
        review.hidden = false;
        preview.alt = 'Newer saved artwork. Image description not yet reviewed.';
        notify('The saved artwork changed. Check your description against the image before saving.');
      } else preview.alt = attemptedAlt;
    },
    async prepare(data) {
      if (needsReview && !data.get('altReviewed')) {
        throw Object.assign(new Error(), { fields: { altReviewed: 'Confirm that the description matches the current image.' } });
      }
      if (!prepared) return;
      const file = await prepared;
      if (!file) throw Object.assign(new Error(), { fields: { image: 'Choose a valid image before saving.' } });
      data.set('image', file);
    },
  };
}

async function prepareImage(source) {
  if (source.size > 6 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(source.type)) return null;
  try {
    const bitmap = await createImageBitmap(source);
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      return png?.size && png.size <= 6 * 1024 * 1024 ? new File([png], 'invitation.png', { type: 'image/png' }) : null;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
const copy = document.querySelector('[data-copy]');
copy?.addEventListener('click', async () => {
  const input = document.querySelector('#share-link');
  const status = document.querySelector('[data-copy-status]');
  if (!(input instanceof HTMLInputElement) || !status) return;
  try {
    await navigator.clipboard.writeText(input.value);
    status.textContent = 'Link copied.';
  } catch {
    input.select();
    status.textContent = 'Link selected. Copy it using your device.';
  }
});

const attendance = document.querySelector('#attendance');
const attending = document.querySelector('[data-attending]');
if (attendance instanceof HTMLSelectElement && attending instanceof HTMLElement && !attendance.disabled) {
  const syncAttendance = () => { attending.hidden = attendance.value !== 'yes'; };
  attendance.addEventListener('change', syncAttendance);
  syncAttendance();
}

function focusLinkedField() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('input, select, textarea, button')) target.focus();
}

const initialError = document.querySelector('[data-error-summary]:not([hidden])');
if (initialError) (document.querySelector('#confirm[aria-invalid="true"], #offline-confirm[aria-invalid="true"]') ?? initialError).focus();
else focusLinkedField();
window.addEventListener('hashchange', focusLinkedField);
