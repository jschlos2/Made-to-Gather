import { response } from './publishing-http.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => String(value).replace(/[&<>"']/g, (character) => entities[character]);

const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" role="img" aria-label="Illustrated sunset and hills">
<rect width="640" height="240" fill="#e9d0a9"/>
<circle cx="440" cy="90" r="49" fill="#a85036"/>
<path fill="#557970" d="M0 150Q225 42 400 170T640 120V240H0Z"/>
<path fill="#264c42" d="M0 198Q206 133 340 201T640 174V240H0Z"/>
</svg>`;

export function proofArtwork() {
  return response(artwork, 200, 'image/svg+xml; charset=utf-8');
}

function page(title, content) {
  return response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Made to Gather</title>
<style>
*{box-sizing:border-box}body{background:#f3eee4;color:#213d34;font:1rem/1.6 system-ui,sans-serif;margin:0}
main{max-width:44rem;margin:clamp(1rem,5vw,4rem) auto;padding:clamp(1.25rem,5vw,3rem);background:#fffcf3;border:1px solid #b4b69e}
h1{font:clamp(2rem,7vw,4rem)/1.07 Georgia,serif;margin:.4em 0}p{margin:0 0 1rem}
.brand{letter-spacing:.12em;text-transform:uppercase;font-size:.8rem;font-weight:700}
img{width:100%;display:block;margin:1.35rem 0}label{display:block;margin-top:1rem}input:not([type=checkbox]),textarea{width:100%;padding:.5rem;font:inherit}textarea{min-height:8rem}
button{background:#264c42;color:white;border:0;padding:.6rem 1.1rem;font:inherit;font-weight:650;cursor:pointer;margin:.6rem .3rem .4rem 0}
button.muted{background:#675044}a{color:#264c42}a:focus-visible,button:focus-visible{outline:3px solid #ad533c;outline-offset:3px}
.details{white-space:pre-wrap}.actions{display:flex;flex-wrap:wrap;gap:.5rem}
</style></head><body><main><p class="brand">Made to Gather</p>${content}</main></body></html>`, 200, 'text/html; charset=utf-8');
}

export function createScreen() {
  return page('Publishing proof', `<h1>Publishing proof</h1><p>Create a synthetic invitation for local testing.</p>
<form method="post" action="/host/publishing/"><button>Create test event</button></form>`);
}

export function hostScreen(event) {
  const path = `/host/publishing/${event.id}`;
  const publicPath = `/invitations/${event.slug}/`;
  return page('Edit test event', `<h1>Edit test event</h1>
<p>${event.published_revision_id ? 'Invitation is published.' : 'Invitation is private.'} Revision counter ${event.version}.</p>
<form method="post" action="${path}/save">
<input type="hidden" name="version" value="${event.version}">
<label for="title">Event title</label><input id="title" name="title" maxlength="100" value="${escape(event.draft_title)}">
<label for="details">Event details</label><textarea id="details" name="details" maxlength="1000">${escape(event.draft_details)}</textarea>
<label><input type="checkbox" name="rsvpOpen"${event.draft_rsvp_open ? ' checked' : ''}> Accept RSVPs when published</label>
<button>Save draft</button></form>
<p><a href="${path}/preview">Preview saved draft</a>${event.published_revision_id ? ` · <a href="${publicPath}">Open public invitation</a>` : ''}</p>
<div class="actions">
<form method="post" action="${path}/publish"><input type="hidden" name="version" value="${event.version}"><button>${event.published_revision_id ? 'Publish changes' : 'Publish invitation'}</button></form>
${event.published_revision_id ? `<form method="post" action="${path}/unpublish"><input type="hidden" name="version" value="${event.version}"><button class="muted">Unpublish invitation</button></form>` : ''}
</div>`);
}

export function invitationScreen({ title, details, artworkUrl, preview, revisionId, rsvpOpen }) {
  const heading = title || 'Untitled invitation';
  return page(heading, `${preview ? '<p>Host preview · RSVP submissions are disabled.</p>' : ''}
<h1>${escape(heading)}</h1><img src="${escape(artworkUrl)}" alt="Illustrated sunset and hills">
<p class="details">${escape(details || 'Event details will appear here.')}</p>
${!preview && rsvpOpen ? `<form method="post" action="./rsvp">
<input type="hidden" name="revisionId" value="${revisionId}">
<input type="hidden" name="submissionId" value="${crypto.randomUUID()}">
<button name="attendance" value="yes">I’ll attend</button><button class="muted" name="attendance" value="no">I can’t attend</button>
</form>` : !preview ? '<p>RSVPs are closed.</p>' : ''}`);
}

export function rsvpConfirmation() {
  return page('RSVP received', '<h1>RSVP received</h1><p>Your test response was saved.</p>');
}
