# Email import

A leader emails the band a setlist: a list of songs in the body and a chart for each as a PDF.
Chordless makes a setlist from it. Two ways in, one review page.

## The flow

1. **Forward the email** to the import address (the Worker below). The Import a Setlist page
   (`/import-setlist`) says so; it has no file picker, and the app reads no email itself: only the
   Worker does. (The app reads a PDF only when one is shared to it, below.)
2. The email is read: the leader (the innermost forwarded sender), the date, the songs in order
   with keys and notes, and each PDF's title, key, tempo and CCLI number
   (`src/js/import/email-setlist.ts`, `email-mime.ts`, `pdf-text.ts`). The subject only says which email it was
   (the reply's "Subject", the page's heading, the list of those waiting): **the setlist is not named after it**,
   since a leader's subject is rarely a name and most are a Sunday's service, which needs none. With no name its
   type is the day's (`determineSetlistType`): a Church Service on a Sunday.
3. The setlist is **held** in the Cloudflare D1 database (`email_imports`, `worker/src/email-imports.ts`)
   under the address the email came from, for a week or until it is made. The reply says what was found
   and links to `/import-setlist`. Nothing is held for a sender Cloudflare could not vouch for (below).
4. The **Import a Setlist page** (`/import-setlist`) lists what waits for the signed-in account: the
   imports from any of its verified addresses (`account_emails`). The only one opens at once; each is
   `/import-setlist/<id>`. An address with no account yet finds its imports once it signs in with it.
   **The app says when one is waiting** (`src/js/import/waiting-imports.ts`): it asks the Worker when it starts,
   whenever it comes back to the foreground (as it does when the person switches from Mail), and when it goes
   online. A toast tells of each one the first time this device sees it, with **Open**; while any wait, the
   menu button has the update's dot and the menu an item for them, and Import Songs' "Import a Setlist" choice
   says how many. On iOS that is how a person who forwarded the email finds it in the installed app. The page
   checks a held setlist as untrusted (`checkImport`, `src/js/import/check-import.ts`):
   every field is validated and cut down. Once the setlist is made the import is removed; **Dismiss**
   removes it unmade.
5. The review page (`src/components/setlist-email-import.ts`) makes the setlist in the default space
   (`importTargetOf`), or another of the person's spaces chosen in **Import into**, the song import's picker
   (`src/components/import-target.ts`); choosing one matches the songs and the leader again there, keeping what
   was decided of each song. A song another space has counts only as other spaces' songs do anywhere
   (`src/js/library/other-songs.ts`): for a church's team, none but its church's own, never another church's or the person's
   Personal ones; for a Personal space, the other spaces that are not a church's. It matches each song to that space's library
   (`src/js/import/import-plan.ts`): CCLI number, then title, then close titles, then a line of a song's
   words, the last two for the person to confirm. A song the library lacks links to SongSelect
   (`src/js/library/songselect-link.ts`) and must be imported with the bookmarklet first, or left out.
   Then **Create setlist**.

**The leader, so the setlist always syncs.** In a Personal space (or an older team) the email's leader is
found among the space's people, or made one, as anywhere. A **church's team** is led only by its worship
leaders' accounts, which the Worker checks: there the email's leader is matched only among them. **By their address first**,
which only the Worker can do, since a device is given no address of a church's people but its own: for a setlist waiting on
the Worker, the page asks `GET /api/email-imports/<id>/leader?team=<team>`, which answers with the worship leader of that team's
church whose account has the leader's address (`account_emails`), or none. It answers only the import's own sender, for a team
of a church they are in, so it says nothing of an address they did not already have. So a leader is found whatever their email
calls them ("david j lloyd" for David Lloyd). **Then by the email's name**, as anywhere: when the Worker knows nobody by that
address, or cannot be asked (offline). Nobody is
made or given an address on the device, "Other…" is not offered, and a leader who is not one of them is
**just the name** (`Setlist.leaderName`), which the Worker takes for a team's setlist. Choosing a leader later
replaces the name. Whatever is chosen, the setlist can sync.

**iOS and Safari on a Mac.** An app installed from the Home Screen or Dock keeps its own data and
sign-in apart from Safari's, and a link from Mail opens in Safari, never the app. So the import is not
in the link: it waits on the server for the account, and the app finds it by opening Import a Setlist.
When the page opens in such a browser (`joinDevice().separateApp`, not standalone), it first says the
setlist is waiting in the app, or to carry on in the browser (remembered for that browser, as a
convenience). No code to copy is needed, unlike sign-in and invites.

No placeholder songs are made: a song is in the library, is imported first, or is left out.

## The chart of a song

Each chart attached to the email is read as ChordPro (`chartToKeep`, `worker/src/read-pdf.ts`; PDF_CHARTS.md) and held with the setlist. Its PDF is not. The page asks for them by themselves
(`GET /api/email-imports/<id>/charts`), and makes the setlist without them if it cannot have them.

- **A song the library has**: the chart is compared with each variant the song lists (`variantsLike`, `src/js/import/email-chart.ts`). The one it is closest to is chosen to begin with, and any other can be. The page says which chords
  differ, and has a button to import the chart as a variant. A song that a setlist being updated has already keeps the variant it has there.
- **A song the library lacks**: SongSelect is offered first, and then "Import the emailed chart".
- **A song under another name** is found by the words of its chart (`songOfWords`), and is the person's to confirm.

Importing puts the chart in the import queue, and opens its steps (IMPORT_WIZARD.md) at `/import-song/<id>?email=<id>&in=<space>`: so everything is asked there as it is of any chart, and the steps come back to the setlist, whatever was done.
There is nothing to tell the setlist of what was imported, as it looks again: the new song or variant is the closest to the chart. What was decided of the setlist (its date, leader and name, the songs, and what it updates) is kept in the session meanwhile.
A chord sheet that SongSelect printed, of a song the library lacks, needs its lead sheet as well, so it goes to the list to wait for that.

In the 61 real emails, 502 of 504 songs have a chart that can be read. Tried from start to finish with two of them on 2026-12-30.

## The Worker (`worker/src/email.ts`, `email()` in `worker/src/index.ts`)

Reads the raw email in memory, holds the setlist and its charts for its sender, and answers them (or says why there is
none). The reply goes only to the envelope sender, threaded on their `Message-ID`. Emails over
25 MB are ignored. The link's origin is `APP_ORIGIN`, `https://chordless.app` when unset.

**Who sent it** (`worker/src/email-sender.ts`). Email Routing checks SPF, DKIM and DMARC before the Worker
runs, and puts its results first in the message, as an `Authentication-Results` field from
`mx.cloudflare.net`. Only that first field is read (a sender can add fields of their own further down,
and `headers.get` joins them all), and only `dmarc=pass` counts: SPF or DKIM alone can pass for another
domain than the one in `From:`. The setlist is held under the `From:` address (the person who forwarded
it, not the leader inside). Without a pass, the reply says it could not confirm the sender, and nothing
is held. Cloudflare's `reply()` needs a DMARC pass too. An address keeps its newest 20; expired ones are
swept when the next is held.

**An email is taken whatever happens to its reply.** An email handler that throws makes Cloudflare give the sending server a
temporary failure, and it tries again, every ten to thirty minutes, for days: when `reply()` was refused ("original email is not
repliable or exceeds reply limit"), every delivery held the setlist again, and a person found dozens waiting (December 2026). So
`handleEmail` never throws over the reply: a refused reply is recorded (`chordless.worker.email`, docs/OBSERVABILITY.md, in error so that the trigger in `infra/honeycomb-alerts/` mails us) and the
setlist waits in the app all the same, which tells the person. **The same email is held once**: the held import keeps a hash of the
email's `Message-ID` in its body (`messageKey`), and an email whose setlist is already held for that sender is taken without being
read or answered again. (Once the setlist is made or dismissed its row is gone, and with it the hash: an email delivered again after
that would be held again. Nothing retries now, so that is left.) The reply's `References` are worked out as Cloudflare does (RFC
5322: the email's own, else its one `In-Reply-To`, then its `Message-ID`), since any other is refused.

### Setting it up

Email Routing is on the domain, so it is Terraform, not `wrangler.toml`: `infra/cloudflare/main.tf`
(`cloudflare_email_routing_settings`, the `import` rule that sends `import@chordless.app` to the Worker
`chordless`, and the catch-all). The replies are sent with SPF and DKIM aligned to `chordless.app`, and `_dmarc.chordless.app` says
`p=quarantine` (`cloudflare_dns_record.dmarc`): without a DMARC policy, Gmail and Yahoo put them in spam. Deploy the Worker as usual.

The address is public: anyone who knows it can email it and get a reply to the address they sent from.
The reply is short and goes only to the sender. Two rate limits (`EMAIL_PER_SENDER`, `EMAIL_OVERALL`, in
`wrangler.toml`) drop an email over either without a reply; forged senders get round the first, hence the
second. Only a sender with a DMARC pass has anything held.

### Trying it locally

```
npx vite build
npx wrangler dev --config dist/chordless/wrangler.json
curl -X POST "http://localhost:8787/cdn-cgi/handler/email?from=you@example.com&to=import@chordless.app" \
  --data-binary @some.eml
```

The `.eml` needs a `Message-ID` header, and, to be held, a first header
`Authentication-Results: mx.cloudflare.net; dmarc=pass` (which local `wrangler dev` does not add) and a
`From:` with an address signed in to the local app. The reply is written under `dist/chordless/.wrangler/`.

## A song's note

What the leader wrote of one song ("Simon to sing the bridge") goes with it: the rest of its line after the key, and **the lines directly under it** (its
structure, say), up to an empty line. An empty line ends it because what follows one is a heading ("Set 2", "Communion") or the end of the email: so it was
in all 61 real emails kept for testing. Headings, thanks and signatures are left out without one too, and so is text that ends in a colon, which is about the
songs after it. The import page has it in a box by the song. It is then shown on the song, for everyone
(ANNOTATIONS.md). Of the 18 songs in those emails with a note, 15 are read whole and none wrongly (2026-12-27). The other
three are in brackets before the key ("Holding Nothing Back (big, rock guitar style) in G"), and are left as another title, which a bracket there nearly always
is.

## The note

What the leader wrote beside the songs ("Practice at 9, and keep it simple") is offered as the setlist's note (ANNOTATIONS.md, "A note on the
whole setlist"). `noteFromText` (`src/js/import/email-note.ts`) takes the text of the innermost message and leaves out the lines of the song list, links,
addresses, phone numbers, the greeting, the sign-off and the signature, and anything quoted from an earlier message. It is cut at 2,000 characters.
It is a guess, and nobody but the person importing sees it until they save: the page shows it in a box to trim or clear, and says who will see it.

A new setlist gets it. An update puts it in place of the setlist's own note only if the person ticks that; a setlist with no note is given it unless they
untick it.

## Privacy

What is held (for a week, or until made or dismissed) is titles, keys, CCLI numbers, the date, the
leader's name and email, the address it came from, the note above (decided 2026-12-27), and the ChordPro read from the chart of each song (decided 2026-12-30): never a PDF, the rest of the body, or the `To:`/`Cc:` lists.

**The charts are in the row, in the Cloudflare D1 database**, though charts are otherwise kept in R2 alone (CENTRAL_STORAGE.md). It is a deliberate exception (the owner, 2026-12-30): they are there for a week at most, and go with the row, with nothing else
to sweep. They are about 14 KB for an email, and 24 KB at most in the real ones. Where they would be too much to keep (256 KB), the setlist is held without them. Neither the list nor the setlist's own answer has them.
`src/privacy.html` says so.

## A PDF shared to the app

Email apps do not share an email to a web app, so Share To is not a way in for a whole email.
WhatsApp cannot share text messages, or a selection of messages, to another app, so a whole setlist
cannot come that way. A downloaded PDF can: Share on it, then Chordless (the manifest's
`share_target` accepts `application/pdf`; Chromium only, so Android and installed Windows). The
service worker keeps it for `/import-song` (`shared-incoming.ts`), which sends it to the Worker. One that is a lead sheet waits to be imported. Any other is a chart, and waits to be imported as the ChordPro that is read from it (PDF_CHARTS.md): if the library has its song, using that
is mostly what is suggested, and it can then be added to a setlist in the chart's key. A PDF with no text to read is known by its file's name alone: its song is looked for (`matchLibrary`), and can be opened or added to a setlist (`<chart-match>`), or found on SongSelect. The PDF reader (`assets/pdfjs-*.js`, 1.6 MB)
is not precached but deferred: it is fetched and kept shortly after the app loads (docs/BUILD.md), so it works offline; before that it is fetched the first time it is needed.
