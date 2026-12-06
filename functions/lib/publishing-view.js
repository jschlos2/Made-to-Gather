import { editorFields, missingPublicationFields, timeZones } from './publishing-fields.js';
import { response } from './publishing-http.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value = '') => String(value).replace(/[&<>"']/g, (character) => entities[character]);
const steps = [['details', 'Event details'], ['artwork', 'Invitation artwork'], ['rsvp', 'RSVP setup'], ['preview', 'Preview'], ['publish', 'Publish']];
const versionField = (event) => `<input type="hidden" name="version" value="${event.version}">`;
const eventPath = (event) => `/host/publishing/${event.id}`;
export const publicPath = (event) => `/invitations/${event.slug}/`;

function page(title, content, { status = 200, guest = false } = {}) {
  return response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Made to Gather</title><link rel="stylesheet" href="/creator/creator.css">
<script src="/creator/creator.js" defer></script></head>
<body class="${guest ? 'guest-page' : 'host-app'}"><a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="${guest ? '#main' : '/host/publishing/'}">Made to Gather<span>.</span></a>
${guest ? '' : '<span class="top-label">Host workspace</span>'}</header>
<main id="main" class="${guest ? 'guest-main' : 'shell'}">${content}</main></body></html>`, status, 'text/html; charset=utf-8');
}

function publicationStatus(event) {
  return event.published_revision_id ? 'Published' : event.has_published ? 'Unpublished' : 'Draft';
}

function badges(event) {
  const status = publicationStatus(event);
  const rsvp = event.published_revision_id && event.live_rsvp_open ? 'RSVPs open' : 'RSVPs closed';
  return `<span class="badge ${status === 'Published' ? 'green' : ''}">${status}</span><span class="badge neutral">${rsvp}</span>`;
}

export function dashboard(events) {
  const cards = (group, items) => items.length ? `<section class="event-section"><h2>${group}</h2><div class="event-grid">
  ${items.map((event) => {
    const fields = editorFields(event.draft_editor);
    return `<article class="event-card"><div class="event-icon" aria-hidden="true">✳</div><div class="event-info">
    <h3><a href="${eventPath(event)}">${esc(event.draft_title || 'Untitled event')}</a></h3>
    ${fields.date ? `<p>${esc(displayDate(fields.date))}</p>` : '<p>Date to be added</p>'}
    <div class="badges">${badges(event)}</div></div>
    <a class="event-arrow" aria-label="Edit ${esc(event.draft_title || 'Untitled event')}" href="${eventPath(event)}">↗</a></article>`;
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
  return `${hints ? `<span class="help" id="${name}-hint">${hints}</span>` : ''}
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

function form(event, section, fields, next, enctype = '') {
  return `<form class="editor-form" method="post" action="${eventPath(event)}/${section}" ${enctype}>${versionField(event)}${fields}
  <div class="form-footer"><button class="primary" name="save" value="next">Save and continue <span aria-hidden="true">→</span></button>
  <button class="quiet" name="save" value="stay">Save draft</button>${next ? `<a class="quiet next-step" href="${eventPath(event)}/${next}">Continue with saved draft</a>` : ''}</div></form>`;
}

function detailsScreen(event, fields, errors) {
  return form(event, 'details', `
  <div class="field-grid">${input('title', 'Event title', 'maxlength="100" placeholder="e.g. A garden gathering"', fields.title, errors)}
  ${input('hostName', 'Hosted by', 'maxlength="100" placeholder="Your name or group"', fields.hostName, errors)}
  ${input('date', 'Date', 'type="date"', fields.date, errors)}
  ${input('time', 'Start time', 'type="time"', fields.time, errors)}</div>
  <div class="field"><label for="timeZone">Time zone</label><select id="timeZone" name="timeZone" ${validity('timeZone', '', errors)}>
  ${timeZones.map(([value, label]) => `<option value="${value}"${fields.timeZone === value ? ' selected' : ''}>${label} · ${value.replaceAll('_', ' ')}</option>`).join('')}</select>${help('timeZone', '', errors)}</div>
  ${input('location', 'Guest-visible location', 'maxlength="250" placeholder="Venue, address, or general area"', fields.location, errors, 'Anyone with the published link can see this. Use a general area if the address should stay private.')}
  ${textarea('details', 'Invitation message', fields.details, errors, 1000, 'Optional. Share a welcome, dress code, or anything guests should know.')}`, 'artwork');
}

function artworkScreen(event, fields, errors) {
  const currentArt = event.draft_artwork_id ? `<img data-art-preview src="${eventPath(event)}/artwork/${event.draft_artwork_id}" alt="${esc(event.draft_artwork_alt)}">` : '<img data-art-preview hidden alt="">';
  return form(event, 'artwork', `<div class="artwork-setup">
  <div class="art-stage">${currentArt}<div data-art-empty ${event.draft_artwork_id ? 'hidden' : ''}><span class="art-icon" aria-hidden="true">✳</span><strong>Make it your own</strong><span>Your invitation artwork will appear here.</span></div></div>
  <div class="field"><label for="image">${event.draft_artwork_id ? 'Replace artwork' : 'Upload artwork'}</label>
  <input type="file" id="image" name="image" accept="image/png,image/jpeg,image/webp" ${validity('image', true, errors)}>
  ${help('image', 'PNG, JPG, or WebP up to 6 MB. Optional. Draft artwork is private.', errors)}
  <p class="field-error" role="status" data-upload-status></p></div>
  ${input('alt', 'Image description (alt text)', 'maxlength="180" placeholder="e.g. A watercolor garden with pink flowers"', fields.alt, errors, 'Describe the image for someone who can’t see it. Include essential event details in the invitation text too.')}</div>`, 'rsvp', 'enctype="multipart/form-data" data-artwork-form');
}

function rsvpScreen(event, fields, errors) {
  return form(event, 'rsvp', `<div class="callout pale">${checkbox('rsvpOpen', 'Accept RSVPs when published', fields.rsvpOpen, 'Guests can respond Yes or No. Changes here apply when you publish the next revision.')}</div>
  <div class="field-grid">${input('maxAdults', 'Maximum adults per response', 'type="number" min="1" max="12" required', fields.rsvp.maxAdults, errors)}
  ${input('maxChildren', 'Maximum children per response', 'type="number" min="0" max="12" required', fields.rsvp.maxChildren, errors, 'Set to 0 to hide this question.')}</div>
  <div class="field"><label for="contact">Guest email</label><select id="contact" name="contact" ${validity('contact', true, errors)}>
  ${[['none','Don’t ask for email'],['optional','Ask for email (optional)'],['required','Require email']].map(([key,label]) => `<option value="${key}" ${fields.rsvp.contact === key ? 'selected' : ''}>${label}</option>`).join('')}</select>${help('contact', 'We always ask for the guest’s name.', errors)}</div>
  <div class="options">${checkbox('dietary', 'Ask about dietary needs', fields.rsvp.dietary, 'Optional for guests who are attending.')}
  ${checkbox('message', 'Let guests leave a message', fields.rsvp.message, 'Optional for all guests.')}</div>`, 'preview');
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
  return `<article class="invitation"><header class="invite-header"><p class="eyebrow">YOU’RE INVITED</p><h1>${esc(event.title || 'Untitled event')}</h1>
  ${fields.hostName ? `<p>Hosted by ${esc(fields.hostName)}</p>` : ''}</header>
  ${artworkUrl ? `<img class="invite-art" src="${esc(artworkUrl)}" alt="${esc(event.artwork_alt)}">` : '<div class="invite-ornament" aria-hidden="true">✳</div>'}
  <div class="invite-body"><dl class="invite-facts"><div><dt>When</dt><dd>${fields.date ? esc(displayDate(fields.date)) : 'Date to be added'}${fields.time ? `<br>${esc(displayTime(fields.time, fields.timeZone))}` : ''}</dd></div>
  <div><dt>Where</dt><dd>${esc(fields.location || 'Location to be added')}</dd></div></dl>
  ${event.details ? `<p class="invite-message">${esc(event.details)}</p>` : ''}
  ${event.rsvp_open ? `<section class="guest-rsvp"><h2>Will you be there?</h2>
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
  const publishErrors = action === 'unpublish' ? {} : errors;
  const unpublishErrors = action === 'unpublish' && errors.confirm ? { 'offline-confirm': errors.confirm } : {};
  return `${live ? `<section class="callout pale"><p><strong>${event.draft_changed ? 'Saved changes aren’t live yet' : 'Your invitation is live'}</strong></p>
  <label for="share-link">Shareable link</label><div class="share-row"><input id="share-link" readonly value="${esc(href)}"><button class="outline" type="button" data-copy>Copy link</button></div>
  <p class="help" data-copy-status role="status"></p><a href="${esc(href)}">Open guest invitation ↗</a></section>` : ''}
  <section class="review"><h3>What guests will see</h3><p>Anyone with your published link can view these details. Share it with people you want to invite.</p>
  <dl><div><dt>Event</dt><dd>${esc(event.draft_title || 'To be added')}</dd></div>
  <div><dt>Hosted by</dt><dd>${esc(fields.hostName || 'To be added')}</dd></div>
  <div><dt>When</dt><dd>${fields.date ? esc(displayDate(fields.date)) : 'To be added'}${fields.time ? ` · ${esc(displayTime(fields.time, fields.timeZone))}` : ''}</dd></div>
  <div><dt>Location</dt><dd>${esc(fields.location || 'To be added')}</dd></div>
  <div><dt>Invitation</dt><dd>${event.draft_artwork_id ? 'Custom artwork' : 'No artwork'}${event.draft_details ? ' · Message included' : ''}</dd></div>
  <div><dt>RSVPs</dt><dd>${event.draft_rsvp_open ? 'Open to guests' : 'Closed to guests'}</dd></div></dl></section>
  ${ready ? `<form method="post" action="${eventPath(event)}/publish">${versionField(event)}
  ${checkbox('confirm', 'I’ve reviewed the information guests can see.', false, '', publishErrors)}${help('confirm', '', publishErrors)}
  <div class="form-footer"><button class="primary">${live ? 'Publish changes' : 'Publish event'}</button></div></form>`
  : `<div class="callout"><strong>Finish these details before publishing</strong><ul>${Object.values(missing).map(message => `<li>${esc(message)}</li>`).join('')}</ul><a href="${eventPath(event)}/details">Edit event details</a></div>`}
  ${live ? `<details class="offline"${action === 'unpublish' ? ' open' : ''}><summary>Take invitation offline</summary><p>Guests will lose access and RSVPs will stop. Saved drafts and existing responses will stay in the record.</p>
  <form method="post" action="${eventPath(event)}/unpublish">${versionField(event)}${checkbox('confirm', 'Take this invitation offline.', false, '', unpublishErrors, 'offline-confirm')}${help('offline-confirm', '', unpublishErrors)}
  <button class="outline">Unpublish invitation</button></form></details>` : ''}`;
}

const copy = {
  details: ['Event details', 'Set the scene for your gathering. You can save an incomplete draft and finish it later.'],
  artwork: ['Invitation artwork', 'Give guests a first look at your gathering with artwork of your own.'],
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
  if (values && section === 'details') Object.assign(fields, values);
  if (values && section === 'artwork') fields.alt = values.alt;
  if (values && section === 'rsvp') {
    fields.rsvp = { ...values, dietary: values.dietary === 'on', message: values.message === 'on' };
    fields.rsvpOpen = values.rsvpOpen === 'on';
  }
  const panels = {
    details: () => detailsScreen(event, fields, errors), artwork: () => artworkScreen(event, fields, errors),
    rsvp: () => rsvpScreen(event, fields, errors), preview: () => previewScreen(event, fields, mode),
    publish: () => publishScreen(event, fields, errors, origin, action),
  };
  return page(copy[section][0], `<div class="workspace"><aside class="rail"><a class="back" href="/host/publishing/">← All events</a>
  <h2>${esc(event.draft_title || 'Untitled event')}</h2><div class="badges">${badges(event)}</div>
  <nav aria-label="Event setup"><ol>${steps.map(([key, label], index) => `<li>
    <a href="${eventPath(event)}/${key}" ${section === key ? 'aria-current="step"' : ''}><span class="step-number">${index + 1}</span>${label}</a></li>`).join('')}</ol></nav>
  <p class="rail-note">${event.published_revision_id ? 'Draft edits go live when you publish them.' : 'Your draft stays private until you publish.'}</p></aside>
  <section class="panel"><header class="panel-heading"><p class="eyebrow">STEP ${steps.findIndex(([name]) => name === section) + 1} OF ${steps.length}</p><h1>${copy[section][0]}</h1><p>${copy[section][1]}</p></header>
  ${error ? `<div class="alert" role="alert" tabindex="-1" data-error-summary>${esc(error.message)}${error.status === 409 ? ` <a href="${eventPath(event)}/${section}">Reload saved draft</a>.` : ''}</div>` : ''}
  ${notice ? `<p class="notice" role="status">✓ ${esc(notice)}</p>` : ''}
  ${panels[section]()}</section></div>`, { status: error?.status });
}

export function invitationScreen(event, artworkUrl, input = {}, error) {
  return page(event.title, invitationContent(event, editorFields(event.editor), { artworkUrl, input, errors: error?.fields }), { guest: true, status: error?.status });
}

export function rsvpConfirmation(slug) {
  return page('RSVP received', `<section class="invitation"><div class="invite-body">
  <p class="eyebrow">RESPONSE SAVED</p><h1>Thanks for replying</h1><p>Your RSVP has been received.</p><a href="/invitations/${esc(slug)}/">Return to the invitation</a></div></section>`, { guest: true });
}
