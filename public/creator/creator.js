const upload = document.querySelector('[data-artwork-form]');
if (upload instanceof HTMLFormElement) {
  const input = upload.querySelector('input[type=file]');
  const preview = upload.querySelector('[data-art-preview]');
  const empty = upload.querySelector('[data-art-empty]');
  const status = upload.querySelector('[data-upload-status]');
  let normalized;
  let previewUrl;
  input?.addEventListener('change', () => {
    const source = input.files?.[0];
    normalized = source && (async () => {
      if (source.size > 6 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(source.type)) {
        return null;
      }
      const bitmap = await createImageBitmap(source);
      try {
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!png || png.size > 6 * 1024 * 1024) return null;
        return new File([png], 'invitation.png', { type: 'image/png' });
      } finally {
        bitmap.close();
      }
    })().catch(() => null);
    const selection = normalized;
    if (!selection) {
      status.textContent = '';
      return;
    }
    status.textContent = 'Preparing image…';
    void selection.then((file) => {
      if (selection !== normalized) return;
      status.textContent = file ? 'Image ready. Save to keep it.' : 'This image could not be prepared. Try another image up to 6 MB.';
      if (!file) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.hidden = false;
      empty.hidden = true;
    });
  });
  let submitting = false;
  upload.addEventListener('submit', async (event) => {
    if (!normalized) return;
    event.preventDefault();
    if (submitting) return;
    submitting = true;
    const selection = normalized;
    const submitter = event.submitter;
    const file = await selection;
    try {
      if (!file || selection !== normalized) {
        input?.focus();
        return;
      }
      const form = new FormData(upload);
      const alt = String(form.get('alt') ?? '').trim();
      const altField = upload.querySelector('#alt');
      if (!alt) {
        status.textContent = 'Add a short description for the artwork.';
        altField?.focus();
        return;
      }
      form.set('image', file);
      status.textContent = 'Saving artwork…';
      const result = await fetch(upload.action, {
        method: 'POST', headers: { Accept: 'application/json' }, body: form,
      });
      if (!result.ok) {
        const issue = await result.json();
        status.textContent = issue.fields?.image || issue.fields?.alt || issue.error;
        (issue.fields?.alt ? altField : input)?.focus();
        return;
      }
      const destination = submitter?.value === 'next'
        ? upload.action.replace(/artwork$/, 'rsvp')
        : upload.action;
      window.location.assign(destination + '?notice=saved');
    } catch {
      status.textContent = 'Artwork could not be saved. Try saving again.';
    } finally {
      submitting = false;
    }
  });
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

document.querySelector('[data-error-summary]')?.focus();
