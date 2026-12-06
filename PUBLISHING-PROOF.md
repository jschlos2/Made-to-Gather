# Publishing proof

This Pages Functions prototype starts at `/host/publishing/` and renders guest invitations under `/invitations/`. It uses the existing host Access middleware. A separate D1 binding holds synthetic events, published revisions, and RSVP choices. The established invitation routes and migrations are independent.

## Run locally

Use an isolated checkout and Node 22 or newer. The example configuration contains only local fixture IDs and enables a loopback-only host identity.

```sh
npm ci
npm run build
cp -n wrangler.publishing.local.jsonc wrangler.jsonc
npx wrangler@4.171.0 d1 migrations apply publishing-proof-local --local
npx wrangler@4.171.0 d1 migrations apply publishing-legacy-fixture --local
npx wrangler@4.171.0 pages dev dist --ip 127.0.0.1 --port 8794
```

Use `cp -n` in this isolated checkout so an existing Wrangler file is never overwritten. Verify that the active config is the local fixture config before starting. Open [Create test event](http://127.0.0.1:8794/host/publishing/).

1. Create a test event. Save its title with empty details and open the host preview. The public URL remains unavailable.
2. Add fictional details, enable RSVPs, save the draft, and publish. Open the public link and submit a test response.
3. Change the details and save. The preview shows the change while the public page shows the previous revision.
4. Publish the change to the same link. Unpublish and verify the public link and its artwork are unavailable.
5. Publish again. The same link works with a new published revision.

From another terminal:

```sh
node scripts/verify-publishing.mjs http://127.0.0.1:8794
npm run verify:rsvp -- http://127.0.0.1:8794
```

The proof collects an attendance choice only and serves a single generated artwork fixture through its draft and published authorization paths. Its local data is synthetic. The prototype routes require an explicit enable flag. A remote pilot would need a dedicated D1 binding, real Access policy configuration, and the local host bypass omitted.
