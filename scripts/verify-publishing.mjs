import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest as hostRoute } from '../functions/host/publishing/[[path]].js';
import { onRequest as guestRoute } from '../functions/invitations/[[path]].js';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8795');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use an isolated loopback server.');
const base = url.origin;
const enabled = { PUBLISHING_PROOF_ENABLED: 'true' };

function request(path, values) {
  const headers = { Accept: 'application/json' };
  if (!values) return new Request(base + path, { headers });
  return new Request(base + path, {
    method: 'POST',
    headers: { ...headers, Origin: base },
    body: values instanceof FormData ? values : new URLSearchParams(values),
  });
}

async function send(path, status, values) {
  const result = await fetch(request(path, values));
  assert.equal(result.status, status, `Unexpected status for ${values ? 'mutation' : 'read'}`);
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  return result;
}

const event = await (await send('/host/publishing/', 201, {})).json();
const host = `/host/publishing/${event.id}`;
const guest = `/invitations/${event.slug}/`;
const preview = `${host}/preview`;
const submit = `${guest}rsvp`;
const incomplete = { version: 1, title: 'Synthetic invitation', timeZone: 'America/Los_Angeles' };
const complete = {
  title: 'Synthetic invitation', hostName: 'Synthetic host', details: 'Original test details',
  timeZone: 'America/Los_Angeles', time: '14:30', date: '2027-07-16', location: 'Test garden',
};

await send(guest, 404);
await send(submit, 404, { revisionId: crypto.randomUUID(), submissionId: crypto.randomUUID(), attendance: 'yes' });
await send(preview, 200);
await send(`${host}/details`, 200, incomplete);
const invalidPublish = await (await send(`${host}/publish`, 422, { version: 2, confirm: 'on' })).json();
assert.ok(invalidPublish.fields.hostName && invalidPublish.fields.location);
await send(`${host}/details`, 409, incomplete);
await send(`${host}/details`, 422, { ...complete, version: 2, date: '2027-02-30' });
await send(`${host}/details`, 200, { ...complete, version: 2 });

const validPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');
function imageForm(version, alt, bytes = validPng) {
  const form = new FormData();
  form.set('version', String(version));
  form.set('alt', alt);
  form.set('image', new Blob([bytes], { type: 'image/png' }), 'fixture.png');
  return form;
}
await send(`${host}/artwork`, 422, imageForm(3, ''));
await send(`${host}/artwork`, 422, imageForm(3, 'Synthetic artwork', Buffer.from('not an image')));
const withArt = await (await send(`${host}/artwork`, 200, imageForm(3, 'Synthetic artwork'))).json();
const draftArtwork = `${host}/artwork/${withArt.draft_artwork_id}`;
await send(draftArtwork, 200);
await send(`${guest}artwork/${crypto.randomUUID()}/${withArt.draft_artwork_id}`, 404);
const settings = { maxAdults: 3, maxChildren: 2, contact: 'required', dietary: 'on', message: 'on', rsvpOpen: 'on' };
const ready = await (await send(`${host}/rsvp`, 200, { ...settings, version: withArt.version })).json();
assert.match(await (await send(preview, 200)).text(), /Guest responses are disabled in preview/);
await send(`${host}/publish`, 422, { version: ready.version });
await send(guest, 404);

const publish = (version) => fetch(request(`${host}/publish`, { version, confirm: 'on' }));
const concurrent = await Promise.all([publish(ready.version), publish(ready.version)]);
assert.deepEqual(concurrent.map((result) => result.status).sort(), [200, 409]);
const first = await concurrent.find((result) => result.ok).json();
const firstArt = `${guest}artwork/${first.published_revision_id}/${withArt.draft_artwork_id}`;
assert.equal((await send(firstArt, 200)).headers.get('Content-Type'), 'image/png');
const original = await (await send(guest, 200)).text();
assert.match(original, /Original test details/);
assert.match(original, /Synthetic artwork/);
assert.match(original, /Dietary needs/);

const rsvp = {
  revisionId: first.published_revision_id, submissionId: crypto.randomUUID(), attendance: 'yes',
  name: 'Synthetic respondent', email: 'fixture@example.invalid', adults: 2, children: 1,
};
await send(submit, 422, { ...rsvp, email: 'invalid' });
await send(submit, 422, { ...rsvp, adults: 4 });
assert.equal((await (await send(submit, 201, rsvp)).json()).duplicate, false);
assert.equal((await (await send(submit, 200, rsvp)).json()).duplicate, true);
await send(submit, 409, { ...rsvp, attendance: 'no' });
const simultaneousRsvp = { ...rsvp, submissionId: crypto.randomUUID() };
const results = await Promise.all([fetch(request(submit, simultaneousRsvp)), fetch(request(submit, simultaneousRsvp))]);
assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);

const edited = await (await send(`${host}/details`, 200, {
  ...complete, version: first.version, details: 'Revised test details <sample>',
})).json();
const replaced = await (await send(`${host}/artwork`, 200, imageForm(edited.version, 'Revised artwork'))).json();
await send(draftArtwork, 404);
await send(firstArt, 200);
await send(`${guest}artwork/${first.published_revision_id}/${replaced.draft_artwork_id}`, 404);
const savedOnly = await (await send(host, 200)).json();
assert.equal(savedOnly.draft_changed, 1);
assert.match(await (await send(preview, 200)).text(), /Revised test details &lt;sample&gt;/);
assert.match(await (await send(guest, 200)).text(), /Original test details/);
const closed = await (await send(`${host}/rsvp`, 200, {
  ...settings, version: replaced.version, rsvpOpen: '',
})).json();
const second = await (await publish(closed.version)).json();
assert.equal(second.slug, first.slug);
assert.notEqual(second.published_revision_id, first.published_revision_id);
assert.match(await (await send(guest, 200)).text(), /Revised test details &lt;sample&gt;/);
await send(firstArt, 404);
await send(submit, 409, { ...rsvp, revisionId: second.published_revision_id });

await send(`${host}/unpublish`, 422, { version: second.version });
const takenOffline = await (await send(`${host}/unpublish`, 200, { version: second.version, confirm: 'on' })).json();
await send(guest, 404);
await send(`${guest}artwork/${second.published_revision_id}/${replaced.draft_artwork_id}`, 404);
await send(submit, 404, rsvp);
await send(preview, 200);
const reopened = await (await send(`${host}/rsvp`, 200, { ...settings, version: takenOffline.version })).json();
const third = await (await publish(reopened.version)).json();
assert.equal(third.slug, first.slug);
await send(guest, 200);
await send(submit, 409, { ...rsvp, revisionId: third.published_revision_id });
await send(submit, 201, { ...rsvp, revisionId: third.published_revision_id, submissionId: crypto.randomUUID() });
await send(`${host}/unpublish`, 200, { version: third.version, confirm: 'on' });
assert.match(await (await send('/host/publishing/', 200)).text(), /has_published/);
console.log('Local Pages, D1, and R2 passed: partial draft, field validation, artwork privacy and replacement, confirmed publication, RSVP settings, concurrency, edit isolation, and same-link republish.');

const crossOrigin = await fetch(new Request(base + `${host}/details`, {
  method: 'POST', headers: { Origin: 'https://example.invalid' }, body: new URLSearchParams(),
}));
assert.equal(crossOrigin.status, 403);

const db = new DatabaseSync(':memory:');
for (const file of ['0001_publishing.sql', '0002_event_creator.sql']) {
  db.exec(readFileSync(new URL(`../publishing-migrations/${file}`, import.meta.url), 'utf8'));
}
const owner = { iss: 'https://test.cloudflareaccess.com', sub: 'owner-a' };
const other = { ...owner, sub: 'owner-b' };
db.prepare('INSERT INTO publishing_events (id, slug, owner_id) VALUES (?, ?, ?)')
  .run(event.id, event.slug, JSON.stringify([owner.iss, owner.sub]));
const d1Read = {
  prepare(sql) {
    return { bind: (...args) => ({ first: async () => db.prepare(sql).get(...args) }) };
  },
};
const hostCheck = (path, access, values, extra = {}) => hostRoute({
  request: request(path, values), env: { ...enabled, PUBLISHING_DB: d1Read, ...extra }, data: { access },
});
assert.equal((await hostCheck(preview, undefined)).status, 403);
assert.equal((await hostCheck(preview, owner)).status, 200);
assert.equal((await hostCheck(preview, other)).status, 404);
assert.equal((await hostCheck(draftArtwork, other)).status, 404);
for (const action of ['details', 'artwork', 'rsvp', 'publish', 'unpublish']) {
  assert.equal((await hostCheck(`${host}/${action}`, other, { version: 1 })).status, 404);
}
assert.equal((await hostCheck(preview, owner, undefined, { PUBLISHING_DB: null })).status, 503);
for (const [path, values] of [[guest], [firstArt], [submit, rsvp]]) {
  for (const binding of [null, { prepare() { throw Error('Synthetic database outage'); } }]) {
    const result = await guestRoute({
      request: request(path, values), env: { ...enabled, PUBLISHING_DB: binding },
    });
    assert.equal(result.status, 503);
    assert.doesNotMatch(await result.text(), /Synthetic database outage/);
  }
}
assert.equal((await guestRoute({ request: request(guest), env: {} })).status, 404);
console.log('Ownership, cross-origin rejection, disabled-by-default routes, and fail-closed requests passed.');
