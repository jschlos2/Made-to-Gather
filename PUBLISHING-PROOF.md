# Host event creator

Start at `/host/publishing/`. The event creator extends the Pages Functions publishing proof, using the existing host middleware and a dedicated D1 database and R2 bucket. Public invitations render under `/invitations/`. Existing invitations and their production status configuration are outside this workflow.

## Run locally

Use an isolated checkout and Node 22 or newer. Confirm the active Wrangler configuration is the local example. The example contains only synthetic bindings and a loopback-only host identity.

```sh
npm ci
npm run build
cp -n wrangler.publishing.local.jsonc wrangler.jsonc
npx wrangler@4.171.0 d1 migrations apply publishing-proof-local --local --persist-to ../creator-state
npx wrangler@4.171.0 d1 migrations apply publishing-legacy-fixture --local --persist-to ../creator-state
npx wrangler@4.171.0 pages dev dist --ip 127.0.0.1 --port 8795 --persist-to ../creator-state
```

Open [Your events](http://127.0.0.1:8795/host/publishing/). Create an event, save incomplete details, and confirm the draft is private. Add synthetic details and optional artwork, configure RSVPs, preview both layouts, and review what the link will reveal. Explicitly confirm publishing. Submit a synthetic RSVP, make a draft edit, and check that the public link updates only after publishing the new revision.

In another terminal:

```sh
node scripts/verify-publishing.mjs http://127.0.0.1:8795
npm run verify:rsvp -- http://127.0.0.1:8795
```

The event creator needs an explicit enable flag. For any future preview deployment, require Access, omit the local bypass, and provision separate preview storage. Publishing revisions and uploaded artwork are retained to preserve revision references. A later retention policy can clean up assets that are safe to remove.
