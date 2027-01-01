# What the app says

Everything the app says to a person (a toast, a dialog, an empty page, a button) lives in one file,
`src/text/en.ts`, apart from the code that shows it. The code asks for a message by name; the words
can be changed without reading any code.

```ts
toast(t('toast-setlist-moved', { title, space: target.name }), { ... })
```

```fluent
# { $title } is the setlist, { $space } the space it went to.
toast-setlist-moved = Moved { $title } to { $space }.
```

## The file

It is [Fluent](https://projectfluent.org/fluent/guide/), in a template literal (`String.raw`) so that
Vite, the tests and Node all load it as the module it is. That means a message cannot have a backtick
or `${` in it. `{ $name }` puts a value in; a selector does plurals:

```fluent
songs-count = { $count ->
    [one] { $count } song
   *[other] { $count } songs
}
```

- **Names** are lowercase with hyphens, area first: `toast-…`, `action-…` (the buttons on a message),
  `help-…`. A name is never built in code (`t('toast-' + x)` is not found by the test below);
  pass the whole name.
- **Write a comment** above a message: when it is shown, and what each `{ $value }` is. The editor
  shows it, and it is what lets someone reword a message without reading the code.
- **Terms** (a name that starts with `-`) are text several messages share.
- **A message is a whole sentence, or the sentences that go together.** Never a fragment that code
  joins to another in the middle of a sentence (the order of words differs between languages, and a
  writer cannot see the whole). Where whole sentences come and go (the question to delete a space has
  one more sentence when it is a Team the person is a member of), one message for each, joined with a space in code;
  where a clause does, the message in its two forms.
  A number in a sentence, singular or plural, is a selector in the message.

## A link or emphasis in a sentence

A message marks the words with a tag, `<name>words</name>`, and the code says what each tag is
(`js/rich-text.ts`):

```fluent
share-sign-in = Move this Personal Space to Chordless on the <account>Account and Teams page</account> to share this setlist by link.
```

```ts
html`<p>${rich('share-sign-in', undefined, {
  account: words => html`<a href="/account">${words}</a>`,
})}</p>`
```

One level only (no tag inside a tag), and only the names the code gives are tags; any other `<…>` is
shown as it is, and so is anything in a value given to the message (a Team called `<b>`). In the dev
editor the message is edited with its tags in it.

## Errors

An error has two possible readers, and says what it says for one of them.

- **A message written for the person** is a `UserError` (`js/utils/errors.ts`) made from a message of the
  catalogue: `throw new UserError(t('pads-no-name'))`. "Please provide a pad set name." is for them, and
  shown as it is. The Worker's refusal of a request (a `TeamError` with a 4xx status: "This invite is not
  valid") is one too, in the Worker's own words.
- **Any other error is for a developer** ("Upload error: 403", "The share key is the wrong length", a
  failure of the Worker's own, Google's `access_denied`). Where a page has no place for it, say what could
  not be done in words, from the catalogue, and keep the error itself for the console and the reports:
  `this._error = whatToSay(error, t('licence-save-failed'))`. A toast does the same with the error behind
  "Details" (`details: errorMessage(error)`).

Where a message carries the reason after what failed ("Signing in failed: { $reason }"), it has two forms,
and `failedWith(error, t('x-failed', { reason }), t('x-failed-plain'))` picks the one with the reason only
for an error written for the person ("Signing in failed.") otherwise.

So a person is never given text only a developer can use, and one who is given a reason is given it in
words that are theirs to edit. Do not decide what to do by what an error's text says (`message.includes(…)`):
check its type.

## Changing a message

By hand in the file, or in the running app (`just serve`, dev only):

- **Alt + right click** on a message, or on a tooltip, label or placeholder it is in, opens it with its
  comment and the values it has. Save rewrites `src/text/en.ts` (that message only: the diff is its
  lines) and the page takes the new words without reloading, so a toast or a dialog stays where it is.
  Two messages that say the same words are both offered. The dev server also sends a rewrite of the
  file made by hand, so a page that is open takes that too.
- **`/dev/copy.html`** lists every message to change, including the ones that are hard to cause (a
  failure of a save).
- **`?copy=keys`** on any address shows the name of each message in place of its words.

Nothing of the app's own modules is Vite's (no `import.meta.hot`): the dev service worker has
nothing cached ahead, and would fail to start the app offline on the Vite client it would need.

The editor is a Vite plugin (`vite-plugins/copy-editor.ts`) and `js/app/copy-editor.ts`, put on the pages
by the dev server and in no built file. It writes a file of the repository, so it answers only to a
request that carries its own header and that reached the server as `localhost`: not by the Tailscale
name the dev server can also be reached by.

## Checks

`tests/text.node.test.ts` fails when the file is not valid Fluent, when a name is in it twice (Fluent keeps the first and logs an error on every page for the rest), when `t('name')` names a message
that is not there, and when a message is there that nothing uses.

## What is not in it yet

Everything the app shows is, but for these, on purpose: the text
`describeSetlistChange` makes, the SongSelect bookmarklet (it runs in SongSelect's page), errors only a developer reads,
the support details in Contact, the warning about a doubtful date in an email (`js/import/email-setlist.ts`), and the Worker's emails.

Where a list of options has its words in a module (`PLAYS`, `PITCHES`, `TUNINGS`, `FONT_CHOICES`, `TINT_PRESETS`), each `label` is a getter that asks for its message, so that an edit in the
dev editor shows at once.

**The words chosen** for the things the app is about: a song's alternatives are its **versions** (the owner, 2027-01-01; they were "variants"). The same song at another time is never called a version: it is an earlier **chart** in its history, or this device's **copy** and the library's where both were changed; what is written on a chart is a **cue** (on a line, a bar or a section) or a **note** (on a whole song, or a whole setlist), never an "annotation" (the owner, 2027-01-01); a church's
people are **team members**, worship leaders and admins; and "space" is kept off the screen, but for **Personal Space**.

New messages go in the catalogue, not in a template. Keep what only the developer needs (an error's
text, a version number) in a toast's `details` or the console, not in the message.

Written in the page, on purpose: what is shown when the app itself has not started (`public/floor.js`, `src/repair.html` and
`public/repair.js`, and the `#boot-failed` message in `src/index.html`). The catalogue is loaded by the app, and these are for the
time it is not there (`docs/RECOVERY.md`).
