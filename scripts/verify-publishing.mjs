import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest as hostRoute } from '../functions/host/publishing/[[path]].js';
import { onRequest as guestRoute } from '../functions/invitations/[[path]].js';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8794');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use an isolated loopback server.');
const base = url.origin;
const enabled = { PUBLISHING_PROOF_ENABLED: 'true' };

function request(path, values) {
  if (!values) return new Request(base + path, { headers: { Accept: 'application/json' } });
  return new Request(base + path, {
    method: 'POST',
    headers: { Origin: base, Accept: 'application/json' },
    body: new URLSearchParams(values),
  });
}

async function send(path, status, values) {
  const result = await fetch(request(path, values));
  assert.equal(result.status, status, `Unexpected status for ${values ? 'mutation' : 'read'}`);
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  return result;
}

const create = await send('/host/publishing/', 201, {});
const event = await create.json();
const host = `/host/publishing/${event.id}`;
const publicPath = `/invitations/${event.slug}/`;
const preview = `${host}/preview`;
const submit = `${publicPath}rsvp`;

await send(publicPath, 404);
await send(submit, 404, { revisionId: crypto.randomUUID(), submissionId: crypto.randomUUID(), attendance: 'yes' });
await send(`${publicPath}artwork/${crypto.randomUUID()}.svg`, 404);
await send(preview, 200);
await send(`${host}/artwork.svg`, 200);
await send(`${host}/save`, 200, { version: 1, title: 'Synthetic invitation', details: '' });
await send(`${host}/publish`, 422, { version: 2 });
await send(`${host}/save`, 409, { version: 1, title: 'Stale draft', details: '' });
await send(`${host}/save`, 200, {
  version: 2, title: 'Synthetic invitation', details: 'Original test details', rsvpOpen: 'on',
});
const draft = await send(preview, 200);
assert.match(await draft.text(), /Original test details/);
await send(publicPath, 404);

const concurrent = await Promise.all([
  fetch(request(`${host}/publish`, { version: 3 })),
  fetch(request(`${host}/publish`, { version: 3 })),
]);
assert.deepEqual(concurrent.map((result) => result.status).sort(), [200, 409]);
const first = await concurrent.find((result) => result.ok).json();
const firstArt = `${publicPath}artwork/${first.published_revision_id}.svg`;
await send(firstArt, 200);
const original = await send(publicPath, 200);
assert.match(await original.text(), /Original test details/);

const rsvp = {
  revisionId: first.published_revision_id, submissionId: crypto.randomUUID(), attendance: 'yes',
};
assert.equal((await (await send(submit, 201, rsvp)).json()).duplicate, false);
assert.equal((await (await send(submit, 200, rsvp)).json()).duplicate, true);
await send(submit, 409, { ...rsvp, attendance: 'no' });
const concurrentRsvp = { ...rsvp, submissionId: crypto.randomUUID() };
const submissions = await Promise.all([
  fetch(request(submit, concurrentRsvp)),
  fetch(request(submit, concurrentRsvp)),
]);
assert.deepEqual(submissions.map((result) => result.status).sort(), [200, 201]);

await send(`${host}/save`, 200, {
  version: first.version, title: 'Updated synthetic invitation', details: 'Revised test details <sample>',
});
assert.match(await (await send(preview, 200)).text(), /Revised test details &lt;sample&gt;/);
const stillLive = await (await send(publicPath, 200)).text();
assert.match(stillLive, /Original test details/);
assert.doesNotMatch(stillLive, /Revised test details/);
const second = await (await send(`${host}/publish`, 200, { version: first.version + 1 })).json();
assert.equal(second.slug, first.slug);
assert.notEqual(second.published_revision_id, first.published_revision_id);
assert.match(await (await send(publicPath, 200)).text(), /Revised test details &lt;sample&gt;/);
await send(firstArt, 404);
await send(submit, 409, { ...rsvp, submissionId: crypto.randomUUID() });
await send(submit, 409, { ...rsvp, revisionId: second.published_revision_id, submissionId: crypto.randomUUID() });

await send(`${host}/unpublish`, 200, { version: second.version });
await send(publicPath, 404);
await send(`${publicPath}artwork/${second.published_revision_id}.svg`, 404);
await send(submit, 404, rsvp);
await send(preview, 200);
const reopened = await (await send(`${host}/save`, 200, {
  version: second.version + 1, title: 'Updated synthetic invitation', details: 'Revised test details <sample>',
  rsvpOpen: 'on',
})).json();
const third = await (await send(`${host}/publish`, 200, { version: reopened.version })).json();
assert.equal(third.slug, first.slug);
await send(publicPath, 200);
await send(submit, 409, { ...rsvp, revisionId: third.published_revision_id });
await send(submit, 201, { ...rsvp, revisionId: third.published_revision_id, submissionId: crypto.randomUUID() });
await send(`${host}/unpublish`, 200, { version: third.version });
console.log('Local Pages and D1 passed: draft, preview, publish race, RSVP retry and collision, edit isolation, close, unpublish, and same-link republish.');

const crossOrigin = await fetch(new Request(base + `${host}/save`, {
  method: 'POST', headers: { Origin: 'https://example.invalid' }, body: new URLSearchParams(),
}));
assert.equal(crossOrigin.status, 403);
for (const [site, expected] of [['same-origin', 201], ['cross-site', 403]]) {
  const nativeForm = await fetch(new Request(base + '/host/publishing/', {
    method: 'POST',
    headers: { Origin: 'null', 'Sec-Fetch-Site': site, Accept: 'application/json' },
    body: new URLSearchParams(),
  }));
  assert.equal(nativeForm.status, expected);
}

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../publishing-migrations/0001_publishing.sql', import.meta.url), 'utf8'));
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
assert.equal((await hostCheck(`${host}/artwork.svg`, other)).status, 404);
for (const action of ['save', 'publish', 'unpublish']) {
  assert.equal((await hostCheck(`${host}/${action}`, other, { version: 1 })).status, 404);
}
assert.equal((await hostCheck(preview, owner, undefined, { PUBLISHING_DB: null })).status, 503);

for (const [path, values] of [[publicPath], [firstArt], [submit, rsvp]]) {
  for (const binding of [null, { prepare() { throw Error('Synthetic database outage'); } }]) {
    const result = await guestRoute({
      request: request(path, values), env: { ...enabled, PUBLISHING_DB: binding },
    });
    assert.equal(result.status, 503);
    assert.doesNotMatch(await result.text(), /Synthetic database outage/);
  }
}
assert.equal((await guestRoute({ request: request(publicPath), env: {} })).status, 404);
console.log('Ownership, cross-origin mutation rejection, disabled-by-default routes, and fail-closed reads and submissions passed.');
