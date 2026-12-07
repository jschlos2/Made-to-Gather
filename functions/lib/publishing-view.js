import { editorFields, missingPublicationFields, timeZones } from './publishing-fields.js';
import { response } from './publishing-http.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value = '') => String(value).replace(/[&<>"']/g, (character) => entities[character]);
const steps = [['invitation', 'Invitation'], ['rsvp', 'RSVP'], ['preview', 'Preview'], ['publish', 'Publish']];
const versionField = (event) => `<input type="hidden" name="version" value="${event.version}">`;
const eventPath = (event) => `/host/publishing/${event.id}`;
export const publicPath = (event) => `/invitations/${event.slug}/`;

function page(title, content, { status = 200, guest = false } = {}) {
  return response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Made to Gather</title><link rel="stylesheet" href="/creator/creator.css">
<script type="module" src="/creator/creator.js"></script></head>
<body class="${guest ? 'guest-page' : 'host-app'}"><a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="${guest ? '#main' : '/host/publishing/'}">Made to Gather<span>.</span></a>
${guest ? '' : '<span class="top-label">Host workspace</span>'}</header>
<main id="main" tabindex="-1" class="${guest ? 'guest-main' : 'shell'}">${content}</main></body></html>`, status, 'text/html; charset=utf-8');
}

function liveRsvp(event) {
  return event.live_rsvp_open ? 'Accepting RSVPs' : 'RSVPs closed';
}

function cardBadges(event) {
  if (!event.published_revision_id) return '<span class="badge neutral">Not shared</span>';
  return `<span class="badge green">Live · ${liveRsvp(event)}</span>
    ${event.draft_changed ? '<span class="badge">Unpublished edits</span>' : ''}`;
}

export function dashboard(events) {
  const cards = (group, items) => items.length ? `<section class="event-section"><h2>${group}</h2><div class="event-grid">
  ${items.map((event) => {
    const fields = editorFields(event.published_revision_id ? event.live_editor : event.draft_editor);
    const title = (event.published_revision_id ? event.live_title : event.draft_title) || 'Untitled event';
    const artwork = event.published_revision_id ? event.live_artwork_id : event.draft_artwork_id;
    return `<article class="event-card"><div class="event-thumb" aria-hidden="true">${artwork
      ? `<img src="${eventPath(event)}/thumbnail" alt="" loading="lazy" decoding="async">`
      : '<span class="event-thumb-empty">✳</span>'}</div><div class="event-info">
    <h3><a href="${eventPath(event)}">${esc(title)}</a></h3>
    ${fields.date ? `<p>${esc(displayDate(fields.date))}</p>` : '<p>Date to be added</p>'}
    <div class="badges">${cardBadges(event)}</div></div>
    <a class="event-arrow" aria-label="Edit ${esc(title)}" href="${eventPath(event)}">↗</a></article>`;
  }).join('')}</div></section>` : '';
  return page('Your events', `<section class="welcome"><div><p class="eyebrow">THE HOST STUDIO</p>
  <h1>Your events</h1><p class="intro">Bring people together, starting with an invitation that feels like you.</p></div>
  <form method="post" action="/host/publishing/"><button class="primary">＋ Create event</button></form></section>
  ${cards('Published', events.filter(event => event.published_revision_id))}
  ${cards('Drafts', events.filter(event => !event.published_revision_id && !event.has_published))}
  ${cards('Unpublished', events.filter(event => !event.published_revision_id && event.has_published))}
  ${events.length ? '' : '<div class="empty"><span class="event-icon" aria-hidden="true">✳</span><h2>Your first gathering starts here</h2><p>Create an event to start a private draft. You can come back to it any time.</p></div>'}`);
}

function help(name, hints, errors) {
  return `${hints ? `<span class="${hints === publishHint ? 'sr-only' : 'help'}" id="${name}-hint">${hints}</span>` : ''}
  ${errors[name] ? `<span class="field-error" id="${name}-error">${esc(errors[name])}</span>` : ''}`;
}

function validity(name, hints, errors) {
  const described = [hints && `${name}-hint`, errors[name] && `${name}-error`].filter(Boolean);
  return `${errors[name] ? 'aria-invalid="true"' : ''} ${described.length ? `aria-describedby="${described.join(' ')}"` : ''}`;
}

function input(name, label, attrs, value, errors, hints = '') {
  return `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" ${attrs} ${validity(name, hints, errors)} value="${esc(value)}">${help(name, hints, errors)}</div>`;
}

function textarea(name, label, value, errors, limit, hints = '') {
  return `<div class="field"><label for="${name}">${label}</label><textarea id="${name}" name="${name}" maxlength="${limit}" ${validity(name, hints, errors)}>${esc(value)}</textarea>${help(name, hints, errors)}</div>`;
}

function checkbox(name, label, checked, details = '', errors = {}, fieldId = name) {
  return `<label class="toggle"><input id="${fieldId}" type="checkbox" name="${name}" ${validity(fieldId, '', errors)}${checked ? ' checked' : ''}><span><strong>${label}</strong>${details ? `<small>${details}</small>` : ''}</span></label>`;
}

const publicationMark = '<span class="required-mark" aria-hidden="true">*</span>';
const publishHint = 'Required to publish.';
const fieldLabels = {
  title: 'Event title', hostName: 'Hosted by', date: 'Date', time: 'Start time',
  timeZone: 'Time zone', location: 'Guest-visible location', details: 'Invitation message',
  image: 'Artwork', alt: 'Image description', altReviewed: 'Review image description',
  maxAdults: 'Maximum adults', maxChildren: 'Maximum children', contact: 'Guest email',
  confirm: 'Publication confirmation', 'offline-confirm': 'Unpublish confirmation',
};

function summary(error, action) {
  const fields = Object.entries(error?.fields ?? {});
  return `<div class="alert error-summary" tabindex="-1" data-error-summary ${error ? '' : 'hidden'}>
    <p data-error-text>${error ? esc(error.message) : ''}</p>
    <ul data-error-links ${fields.length ? '' : 'hidden'}>${fields.map(([key, message]) => {
      const field = key === 'confirm' && action === 'unpublish' ? 'offline-confirm' : key;
      return `<li><a href="#${field}">${esc(fieldLabels[field] || message)}</a> — ${esc(message)}</li>`;
    }).join('')}</ul>
    ${error?.status === 409 ? '<p>Your attempted changes are still below. Copy any text you want to keep before opening the latest saved version.</p>' : ''}
  </div>`;
}

function form(event, section, fields, { next, label, error } = {}) {
  const invitation = section === 'invitation';
  return `<form class="editor-form" method="post" action="${eventPath(event)}/${section}"
    data-draft-form ${error ? 'data-unsaved' : ''} ${invitation ? 'enctype="multipart/form-data" data-artwork-form' : ''}>
    ${versionField(event)}
    <div class="save-strip"><p class="save-state ${error ? 'failed' : 'saved'}" data-save-state role="status" aria-live="polite" aria-atomic="true">${error?.status === 409 ? 'Updated elsewhere' : error ? 'Save failed' : 'Saved'}</p>
    <button class="primary">${label}</button></div>
    <section class="callout conflict" data-conflict tabindex="-1" aria-labelledby="conflict-title" aria-describedby="conflict-note" hidden>
      <h2 id="conflict-title">This event was updated elsewhere.</h2><p id="conflict-note">Your edits are still here. Review the differences below. You can load the other version or keep editing yours and save it when you’re ready.</p>
      <div class="conflict-values" data-conflict-values></div>
      <div class="conflict-actions"><button type="button" class="outline" data-keep-edits>Keep my edits</button>
      <button type="button" class="quiet" data-use-saved>Load newer saved version</button></div>
    </section>
    <fieldset class="draft-fields"><legend class="sr-only">${invitation ? 'Invitation fields' : 'RSVP settings'}</legend>${fields}</fieldset>
    <div class="step-exit"><a href="${eventPath(event)}/${next}">${next === 'rsvp' ? 'Next: RSVP settings' : 'Next: Preview invitation'} →</a></div>
  </form>`;
}

function detailsFields(fields, errors) {
  return `<section class="editor-section" aria-labelledby="event-details">
  <h2 id="event-details">Event details</h2><p class="help">* Required to publish. Save your draft at any point.</p>
  <div class="field-grid">${input('title', 'Event title ' + publicationMark, 'maxlength="100" placeholder="e.g. A garden gathering"', fields.title, errors, publishHint)}
  ${input('hostName', 'Hosted by ' + publicationMark, 'maxlength="100" placeholder="Your name or group"', fields.hostName, errors, publishHint)}
  ${input('date', 'Date ' + publicationMark, 'type="date"', fields.date, errors, publishHint)}
  ${input('time', 'Start time ' + publicationMark, 'type="time"', fields.time, errors, publishHint)}</div>
  <div class="field"><label for="timeZone">Time zone</label><select id="timeZone" name="timeZone" ${validity('timeZone', '', errors)}>
  ${timeZones.map(([value, label]) => `<option value="${value}"${fields.timeZone === value ? ' selected' : ''}>${label} · ${value.replaceAll('_', ' ')}</option>`).join('')}</select>${help('timeZone', '', errors)}</div>
  ${input('location', 'Guest-visible location ' + publicationMark, 'maxlength="250" placeholder="Venue, address, or general area"', fields.location, errors, 'Required to publish. Anyone with the link can see this. Use a general area if the address should stay private.')}
  ${textarea('details', 'Invitation message', fields.details, errors, 1000, 'Optional. Share a welcome, dress code, or anything guests should know.')}</section>`;
}

function artworkFields(event, fields, errors) {
  const url = event.draft_artwork_id ? `${eventPath(event)}/artwork/${event.draft_artwork_id}` : '';
  return `<section class="editor-section artwork-setup" aria-labelledby="invitation-artwork"
    data-artwork data-saved-src="${url}" data-saved-alt="${esc(event.draft_artwork_alt)}">
  <h2 id="invitation-artwork">Invitation artwork <span class="optional">Optional</span></h2>
  <p class="help">Artwork stays in your draft until you publish.</p>
  <div class="art-stage">
    <img data-art-preview ${url ? `src="${url}"` : 'hidden'} alt="${esc(event.draft_artwork_alt)}">
    <label class="art-picker" for="image"><span class="art-picker-copy"><strong id="image-label" data-art-picker-label>${url ? 'Replace artwork' : 'Add your artwork'}</strong>
    <span id="image-hint">PNG, JPG, or WebP up to 6 MB</span></span>
    <input type="file" id="image" name="image" accept="image/png,image/jpeg,image/webp" aria-labelledby="image-label" ${validity('image', true, errors)}></label>
  </div>
  ${help('image', '', errors)}
  <p class="art-state" data-art-state role="status">${url ? 'Saved draft artwork' : ''}</p>
  <p class="art-feedback" role="status" data-upload-status hidden></p>
  <div data-alt-field ${url || errors.alt || errors.altReviewed ? '' : 'hidden'}>${input('alt', 'Image description (alt text)', 'maxlength="180" placeholder="e.g. A watercolor garden with pink flowers"', fields.alt, errors, 'Describe the image for someone who can’t see it. Keep essential event details in the invitation text too.')}</div>
  <div data-alt-review ${errors.altReviewed ? '' : 'hidden'}>${checkbox('altReviewed', 'I’ve checked that this description matches the new image.', false, '', errors)}${help('altReviewed', '', errors)}</div>
  <input type="hidden" name="removeArtwork" value="">
  <div class="art-actions"><button type="button" class="outline" data-cancel-artwork hidden>Cancel replacement</button>
  <button type="button" class="quiet" data-remove-artwork ${url ? '' : 'hidden'}>Remove artwork</button></div>
  <noscript><p class="help">Enable JavaScript to preview, replace, or remove artwork.</p></noscript></section>`;
}

function invitationEditor(event, fields, errors, error) {
  return form(event, 'invitation', detailsFields(fields, errors) + artworkFields(event, fields, errors),
    { next: 'rsvp', label: 'Save invitation', error });
}

function rsvpScreen(event, fields, errors, error) {
  return form(event, 'rsvp', `<p class="rsvp-context"><strong>Live now:</strong> ${event.published_revision_id ? liveRsvp(event) : 'Invitation isn’t shared. Guests can’t respond.'}</p>
  <div class="callout pale">${checkbox('rsvpOpen', 'Accept RSVPs after publishing', fields.rsvpOpen, 'Guests can respond Yes or No. Saving here only updates your draft.')}</div>
  <div class="field-grid">${input('maxAdults', 'Maximum adults per response', 'type="number" min="1" max="12" required', fields.rsvp.maxAdults, errors)}
  ${input('maxChildren', 'Maximum children per response', 'type="number" min="0" max="12" required', fields.rsvp.maxChildren, errors, 'Set to 0 to hide this question.')}</div>
  <div class="field"><label for="contact">Guest email</label><select id="contact" name="contact" ${validity('contact', true, errors)}>
  ${[['none','Don’t ask for email'],['optional','Ask for email (optional)'],['required','Require email']].map(([key,label]) => `<option value="${key}" ${fields.rsvp.contact === key ? 'selected' : ''}>${label}</option>`).join('')}</select>${help('contact', 'We always ask for the guest’s name.', errors)}</div>
  <div class="options">${checkbox('dietary', 'Ask about dietary needs', fields.rsvp.dietary, 'Optional for guests who are attending.')}
  ${checkbox('message', 'Let guests leave a message', fields.rsvp.message, 'Optional for all guests.')}</div>`,
  { next: 'preview', label: 'Save RSVP settings', error });
}

function displayDate(date) {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

function displayTime(time, timeZone) {
  const [hours, minutes] = time.split(':').map(Number);
  const zone = timeZones.find(([id]) => id === timeZone)?.[1] ?? timeZone;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'} · ${zone}`;
}

function invitationContent(event, fields, { preview = false, artworkUrl, input: values = {}, errors = {} } = {}) {
  const rsvp = fields.rsvp;
  const counts = (name, label, max, initial) => `<div class="field"><label for="${name}">${label}</label>
  <select id="${name}" name="${name}" ${validity(name, '', errors)}>${Array.from({ length: max + 1 }, (_, i) => `<option value="${i}"${Number(values[name] ?? initial) === i ? ' selected' : ''}>${i}</option>`).join('')}</select>${help(name, '', errors)}</div>`;
  const titleTag = preview ? 'h2' : 'h1';
  const rsvpTag = preview ? 'h3' : 'h2';
  return `<article class="invitation"><header class="invite-header"><p class="eyebrow">YOU’RE INVITED</p><${titleTag} class="invite-title">${esc(event.title || 'Untitled event')}</${titleTag}>
  ${fields.hostName ? `<p>Hosted by ${esc(fields.hostName)}</p>` : ''}</header>
  ${artworkUrl ? `<img class="invite-art" src="${esc(artworkUrl)}" alt="${esc(event.artwork_alt)}">` : '<div class="invite-ornament" aria-hidden="true">✳</div>'}
  <div class="invite-body"><dl class="invite-facts"><div><dt>When</dt><dd>${fields.date ? esc(displayDate(fields.date)) : 'Date to be added'}${fields.time ? `<br>${esc(displayTime(fields.time, fields.timeZone))}` : ''}</dd></div>
  <div><dt>Where</dt><dd>${esc(fields.location || 'Location to be added')}</dd></div></dl>
  ${event.details ? `<p class="invite-message">${esc(event.details)}</p>` : ''}
  ${event.rsvp_open ? `<section class="guest-rsvp"><${rsvpTag}>Will you be there?</${rsvpTag}>
  ${preview ? '<p class="help">Guest responses are disabled in preview.</p>' : ''}
  ${Object.keys(errors).length ? '<p class="alert" role="alert">Check the highlighted RSVP fields.</p>' : ''}
  <form method="post" action="${publicPath(event)}rsvp"><input type="hidden" name="revisionId" value="${esc(event.revision_id)}"><input type="hidden" name="submissionId" value="${esc(values.submissionId ?? crypto.randomUUID())}">
  <fieldset class="guest-fields"${preview ? ' disabled' : ''}><legend class="sr-only">RSVP</legend>
  <div class="field"><label for="attendance">Your response</label><select name="attendance" id="attendance"><option value="yes">I’ll attend</option><option value="no"${values.attendance === 'no' ? ' selected' : ''}>I can’t attend</option></select></div>
  ${input('name', 'Your name', 'maxlength="100" autocomplete="name" required', values.name, errors)}
  ${rsvp.contact !== 'none' ? input('email', rsvp.contact === 'required' ? 'Email' : 'Email (optional)', `type="email" maxlength="254" autocomplete="email" ${rsvp.contact === 'required' ? 'required' : ''}`, values.email, errors) : ''}
  <div data-attending><div class="field-grid">${counts('adults', 'Adults', rsvp.maxAdults, 1)}${rsvp.maxChildren ? counts('children', 'Children', rsvp.maxChildren, 0) : ''}</div>
  ${rsvp.dietary ? textarea('dietary', 'Dietary needs (optional)', values.dietary, errors, 500) : ''}</div>
  ${rsvp.message ? textarea('message', 'Message for the host (optional)', values.message, errors, 500) : ''}<button class="primary">Send RSVP</button></fieldset></form></section>` : '<p class="help">RSVPs are closed.</p>'}</div></article>`;
}

function previewScreen(event, fields, mode) {
  const preview = `${eventPath(event)}/preview`;
  return `<div class="preview-tools"><p>Private preview · saved draft</p><nav aria-label="Preview size">
  <a href="${preview}?view=desktop" ${mode === 'desktop' ? 'aria-current="true"' : ''}>Desktop</a>
  <a href="${preview}?view=mobile" ${mode === 'mobile' ? 'aria-current="true"' : ''}>Mobile</a></nav></div>
  <div class="preview-stage ${mode}">${invitationContent({ ...event, title: event.draft_title, details: event.draft_details, rsvp_open: event.draft_rsvp_open, artwork_alt: event.draft_artwork_alt }, fields, {
    preview: true, artworkUrl: event.draft_artwork_id && `${eventPath(event)}/artwork/${event.draft_artwork_id}`,
  })}</div>
  <div class="form-footer"><a class="primary" href="${eventPath(event)}/publish">Review publishing <span aria-hidden="true">→</span></a></div>`;
}

function publishScreen(event, fields, errors, origin, action) {
  const missing = missingPublicationFields(event);
  const ready = !Object.keys(missing).length;
  const live = Boolean(event.published_revision_id);
  const href = origin + publicPath(event);
  const consequences = [];
  if (live && Boolean(event.live_rsvp_open) !== fields.rsvpOpen) {
    consequences.push(fields.rsvpOpen
      ? 'Publishing these changes will reopen RSVPs. Guests with the link will be able to respond again.'
      : 'Publishing these changes will close RSVPs. Guests can still see the invitation, and existing responses will be kept.');
  }
  if (live && editorFields(event.live_editor).location !== fields.location) {
    consequences.push('Publishing these changes will change the location guests see. Guests using the existing link will see the updated location.');
  }
  const publishErrors = action === 'unpublish' ? {} : errors;
  const unpublishErrors = action === 'unpublish' && errors.confirm ? { 'offline-confirm': errors.confirm } : {};
  return `<section class="callout publish-checklist" aria-labelledby="publish-checklist">
  <h2 id="publish-checklist">Ready to publish?</h2>
  ${ready ? '<p>Required invitation details are complete.</p>' : `<p>Finish these details before publishing.</p>
  <ul>${Object.entries(missing).map(([field, message]) => `<li><a href="${eventPath(event)}/invitation#${field}">${esc(message)}</a></li>`).join('')}</ul>`}</section>
  <section class="callout pale live-card" aria-labelledby="live-now"><h2 id="live-now">Live now</h2>
  ${live ? `<p class="live-status"><strong>${esc(event.live_title)}</strong> · ${liveRsvp(event)}</p>
  ${event.draft_changed ? '<p class="pending-label">Saved changes aren’t live yet.</p>' : ''}
  <label for="share-link">Live invitation link</label><div class="share-row"><input id="share-link" readonly value="${esc(href)}"><button class="outline" type="button" data-copy>Copy link</button></div>
  <p class="help" data-copy-status role="status"></p><a href="${esc(href)}">Open live invitation ↗</a>` :
  '<p>No public invitation. Guests can’t open the link or RSVP.</p>'}</section>
  ${ready && consequences.length ? `<section class="callout publish-consequences" aria-labelledby="guest-changes">
  <h2 id="guest-changes">What changes for guests</h2><ul>${consequences.map(message => `<li>${message}</li>`).join('')}</ul></section>` : ''}
  <section class="review"><h2>After publishing these changes</h2><p>Anyone with the link, including someone it’s forwarded to, can see the title, host name, date, time, location, artwork, and message below. If RSVPs are open, anyone with the link can respond.</p>
  <dl><div><dt>Event</dt><dd>${esc(event.draft_title || 'To be added')}</dd></div>
  <div><dt>Hosted by</dt><dd>${esc(fields.hostName || 'To be added')}</dd></div>
  <div><dt>When</dt><dd>${fields.date ? esc(displayDate(fields.date)) : 'To be added'}${fields.time ? ` · ${esc(displayTime(fields.time, fields.timeZone))}` : ''}</dd></div>
  <div><dt>Location</dt><dd>${esc(fields.location || 'To be added')}</dd></div>
  <div><dt>RSVPs</dt><dd>${event.draft_rsvp_open ? 'Will accept responses' : 'Will be closed'}</dd></div></dl>
  <div class="review-content"><h3>Invitation message</h3><p class="invite-message">${esc(event.draft_details || 'No message added.')}</p>
  <h3>Artwork</h3>${event.draft_artwork_id ? `<img class="review-art" src="${eventPath(event)}/artwork/${event.draft_artwork_id}" alt="${esc(event.draft_artwork_alt)}">` : '<p>No artwork added.</p>'}</div></section>
  ${ready ? `<form method="post" action="${eventPath(event)}/publish">${versionField(event)}
  ${checkbox('confirm', 'I’m ready to share the invitation and the information shown above.', false, '', publishErrors)}${help('confirm', '', publishErrors)}
  <div class="form-footer"><button class="primary">${live ? 'Publish changes' : 'Publish event'}</button></div></form>`
  : ''}
  ${live ? `<details class="offline"${action === 'unpublish' ? ' open' : ''}><summary>Take invitation offline</summary><p>Guests will lose access and RSVPs will stop. Saved drafts and existing responses will stay in the record.</p>
  <form method="post" action="${eventPath(event)}/unpublish">${versionField(event)}${checkbox('confirm', 'Take this invitation offline.', false, '', unpublishErrors, 'offline-confirm')}${help('offline-confirm', '', unpublishErrors)}
  <button class="outline">Unpublish invitation</button></form></details>` : ''}`;
}

const copy = {
  invitation: ['Your invitation'],
  rsvp: ['RSVP setup', 'Choose how guests respond and what you need to know before the event.'],
  preview: ['Preview invitation', 'See the invitation guests will receive using your most recently saved changes.'],
  publish: ['Review & publish', 'Check the details, choose when to go live, and get a link to share.'],
};

export function editorScreen(event, section, { origin, values, error, mode = 'desktop', notice, action } = {}) {
  const errors = error?.fields ?? {};
  const fields = {
    ...editorFields(event.draft_editor), title: event.draft_title, details: event.draft_details,
    alt: event.draft_artwork_alt, rsvpOpen: Boolean(event.draft_rsvp_open),
  };
  if (values && section === 'invitation') {
    const keys = ['title', 'hostName', 'date', 'time', 'timeZone', 'location', 'details', 'alt'];
    for (const key of keys) if (typeof values[key] === 'string') fields[key] = values[key];
  }
  if (values && section === 'rsvp') {
    fields.rsvp = { ...values, dietary: values.dietary === 'on', message: values.message === 'on' };
    fields.rsvpOpen = values.rsvpOpen === 'on';
  }
  const panels = {
    invitation: () => invitationEditor(event, fields, errors, error),
    rsvp: () => rsvpScreen(event, fields, errors, error), preview: () => previewScreen(event, fields, mode),
    publish: () => publishScreen(event, fields, errors, origin, action),
  };
  return page(copy[section][0], `<div class="workspace ${section === 'invitation' ? 'invitation-workspace' : ''}"><aside class="rail"><a class="back" href="/host/publishing/">← All events</a>
  <p class="rail-event">${esc(event.draft_title || 'Untitled event')}</p>
  <nav aria-label="Event setup"><ol>${steps.map(([key, label], index) => `<li>
    <a href="${eventPath(event)}/${key}" ${section === key ? 'aria-current="step"' : ''}><span class="step-number" aria-hidden="true">${index + 1}</span>${label}</a></li>`).join('')}</ol></nav>
  </aside><section class="panel"><header class="panel-heading"><h1>${copy[section][0]}</h1>${section === 'invitation' ? '<a class="art-jump" href="#invitation-artwork">Artwork <span aria-hidden="true">↓</span></a>' : `<p>${copy[section][1]}</p>`}</header>
  ${summary(error, action)}
  ${notice && section === 'publish' ? `<p class="notice" role="status">✓ ${esc(notice)}</p>` : ''}
  ${panels[section]()}</section></div>
  ${['invitation', 'rsvp'].includes(section) ? `<dialog class="discard-dialog" data-discard-dialog aria-labelledby="discard-title" aria-describedby="discard-note">
  <h2 id="discard-title">Leave without saving?</h2><p id="discard-note">Your unsaved changes on this step will be discarded.</p>
  <form method="dialog"><button class="primary" value="stay" autofocus>Keep editing</button>
  <button class="outline" value="discard" data-discard-action>Leave without saving</button></form></dialog>` : ''}`, { status: error?.status });
}

export function invitationScreen(event, artworkUrl, input = {}, error) {
  return page(event.title, invitationContent(event, editorFields(event.editor), { artworkUrl, input, errors: error?.fields }), { guest: true, status: error?.status });
}

export function rsvpConfirmation(slug) {
  return page('RSVP received', `<section class="invitation"><div class="invite-body">
  <p class="eyebrow">RESPONSE SAVED</p><h1>Thanks for replying</h1><p>Your RSVP has been received.</p><a href="/invitations/${esc(slug)}/">Return to the invitation</a></div></section>`, { guest: true });
}
