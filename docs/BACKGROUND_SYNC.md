# Background sync

Proposed rollout for [space sync](SYNC_ARCHITECTURE.md). The first goal is to send a saved setlist edit
even if the musician closes Chordless on the way out of church and only reconnects later. The second is
to have the next service ready offline. Opening the app, coming online, manual sync and live updates must
continue to work independently of background support.

## What the browser can do

Use [one-off Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
on supporting browsers, initially targeting Chrome on Android over HTTPS. A registration asks the browser
to wake the service worker. It gives no deadline or guarantee of completion. Catch registration failures
even when the API exists. Keep foreground sync on iOS and everywhere else.

A temporary Playwright probe in desktop Chromium with a persistent profile registered a real sync event.
After the last app window closed, the handler read a seeded setlist from the local IndexedDB database,
fetched the app root and wrote a marker visible on reopening. Registration failed in the default test
profile. This tested work continuing after close. Cold restart, offline reconnection, authenticated
writes and Android battery restrictions still need testing.

## Delivery order

1. **Send queued setlist edits.** Extract one bounded batch from the page's push loop. Share its selection,
   attempt recording, response validation and settlement between the page and service worker. Keep page
   notifications, telemetry, pulls and retries outside the batch. Then make the storage and authenticated
   transport adapters usable without a window and register a wake-up after an edit commits.
2. **Refresh upcoming setlists.** Try [periodic background sync](https://developer.chrome.com/docs/capabilities/periodic-background-sync)
   for installed apps where permission allows. Chrome chooses the frequency based partly on engagement.
   Prioritise the open setlist, today in local time, future dates soonest first, then older dates. Always
   send pending edits regardless of date. Fetch referenced songs before marking a setlist ready offline.
   Use the [change feed plan](CHANGE_FEED_PLAN.md) for moves across dates and deletions. Never pass a
   partial result to the full snapshot replacement path.
3. **Resume large song downloads.** Work in small interruptible batches. Prefer songs needed for upcoming
   services, then finish the library. Verify content before advancing a checkpoint. Reconcile a changed
   manifest on resume. Keep online import, conflict choices and source PDFs out of the worker.
4. **Show progress on return.** Read completed and remaining work on opening a view, then subscribe to
   updates. Distinguish queued, running, interrupted and finished work. A killed worker cannot signal
   completion. Recheck durable state and lock ownership before showing a job as running. Keep live charts clear.

## Implementation status

The page uses the bounded sender in `space-push.ts`. The Cloudflare Worker supports
[account checks for queued setlists](API.md#account-checks-for-queued-setlists). The browser still
needs to associate each edit with the confirmed account, prepare eligible batches and register the
service worker. Background delivery remains off until these pieces are in place.

## Rules for the first background write

- Use the existing space_outbox store in the local IndexedDB database as the source of truth. A sync tag
  is a wake-up only. Keep credentials, content, names and addresses out of tags and logs. Register after
  commit and check for missed work at startup. Use event.waitUntil for a bounded attempt.
- Bind work to the account that queued it. Verify the expected account **on the write itself** against
  the session cookie. A separate account lookup can race a switch. Stop on logout, expired credentials,
  changed membership, an unknown owner or a read-only space. Keep local edits. Never create or upgrade
  a missing space in a background task. The Cloudflare Worker still authorises every operation.
- Take the same per-space Web Lock as the page and reread the stream under it. Only send eligible setlists
  from an initialised stream. Preserve team boundaries in shared libraries, leader conversion and the
  requirement that referenced songs already exist remotely. Defer uncertain dependencies to foreground sync.
  Shared annotations travel with setlists. Private annotations need their own account overlay path.
- Reuse version checks and merge rules after lost replies and concurrent edits. Keep refusals available
  for review. Reject transient failures for browser retry, with foreground recovery after retries run out.
  Notify open clients of accepted revisions and reconcile on resume even if no client heard the message.
- Seek review and approval before schema changes to either the local IndexedDB database or the Cloudflare
  D1 database. In particular, review durable ownership and progress checkpoints before adding them.

## Release checks

Test two tabs and a worker racing, an edit during a write, a lost acknowledgement, a conflict, a refusal,
a missing song, a team switch, logout and a different account signing in before delivery. Verify that
unsupported and denied registrations leave foreground behaviour intact. On a real Android phone, edit
offline, close all app windows, reconnect and verify the revision from another device before reopening.
Repeat with a terminated worker and a large library. Check that reopening reflects actual progress,
retries preserve newer edits, and no other account receives data.
