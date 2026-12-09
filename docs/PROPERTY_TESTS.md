# Property and model tests: what they found, and how to write one

In December 2026 we tried the testing approach in Dan Luu's
[Agentic test processes, LLM benchmarks, and other notes on agentic coding](https://danluu.com/ai-coding/)
(randomised, property-based tests and fuzzing in place of hand-picked unit tests; an independent check on what a
test claims) on this app, to see whether it can replace unit tests. This page keeps what it showed. How the tests are
organised is in `docs/TESTING.md` ("Property tests"); the rules they state are in `docs/TRANSPOSING.md` and
`docs/SYNC_ARCHITECTURE.md`. (The article was read in part: the first 40,000 of its 111,000 characters in full, the rest
in summary, so claims below about it are about that part.)

## The answer

**It reduces unit tests a great deal, and does not replace them.** Mutation testing (Stryker, a spike outside the
repository) on `transpose.ts`, 734 mutants:

| Suite | Killed | Score |
| --- | --- | --- |
| The hand-written examples, as they were | 545 | 74% |
| The properties alone | 465 | 63% |
| Both | 594 | 81% |
| What was kept: the properties and the examples that pin a choice (741 mutants after later changes) | 598 | 81% |

The kept mix scores higher than the examples did, with about 300 of the 853 lines of examples gone. But the properties
alone score lower than the examples alone: they miss what nobody states as a rule (the keys offered, special chords,
which of two names is the usual one). What they catch that examples missed is worth more than the examples they replace:
six bugs in code that had unit tests (below).

What stays as an example test: a **choice** (a spelling a convention makes usual, a policy), a **list** nobody states as a
rule, and a **bug** that was found (so that it is a plain test of exactly that, next to the property that found it).

## What was built

| Test | What runs | Server | PR |
| --- | --- | --- | --- |
| `transpose.node.test.ts` | the real transposer on generated chords, keys and charts | none | #534 |
| `space-data-merge.node.test.ts` | the real three-way merge on generated edits | none | #541, #545 |
| `space-data-model.test.ts` (browser) | three devices on IndexedDB, the real store and sync, random edits, syncs, lost requests and answers, going offline, restarts, edits during a pull, setlists made and deleted | `space-server-fake.ts` | #542, #545 to #548 |
| `overlay-sync-model.test.ts` (browser) | the same for a person's overlays (`overlay-sync.ts`): a setlist's state and songs added for oneself, a song's choices, the settings | `overlay-server-fake.ts` | #559, #561 |
| `church-teams-model.test.ts` (browser) | two devices, each with one IndexedDB database for a church's library and a handle, store and sync per team (`teamId`), against one server stream per team: edits, syncs, faults, restarts, a team taken off a device; each team converges to its server and no setlist crosses to another team | `space-server-fake.ts` | this change |
| `library-song-model.test.ts` (browser) | the same for a library's songs (`library-song-sync.ts`) | `library-server-fake.ts` | #550, #554 |
| `space-server-contract.node.test.ts`, `library-server-contract.node.test.ts`, `overlay-server-contract.node.test.ts` | the same random operations sent to a fake and to the Worker's own handler, over the real migrations; every answer must be the same | | #542, #550 |

## What it found

| Found | How | Fixed |
| --- | --- | --- |
| Nashville numbers shown for a minor key counted from the minor tonic, read from the relative major: a song did not convert back | a round trip property | #534 (and a preference for which convention) |
| `getAvailableKeys` gave a key that is not offered (Db) the whole list ascending and unrotated, unlike every other key | stating what the list is | #534 |
| Note names were a table of sharps and flats with special cases (E♯ in F♯ major came out F) | stating the rule | #534 (`docs/TRANSPOSING.md`) |
| A write the server applied whose answer was lost: an edit that put a field back was lost, on every device | the sync model, then a small world (see below) | #545 |
| A setlist deleted on one device and edited on another: the devices stayed apart for good | the sync model with deletes, in 15 runs | #546 (an edit beats a delete) |
| A song's key kept while its chart was taken from the library was never sent: the ETag was cached after a pass that left it to send | the song model, in 231 runs | #550 |
| The same lost answer, for a song upload: a conflict that never clears | the song model | #554 |
| The same lost answer, for a person's overlays: an item put back as it was was taken from the server, losing the change | the overlay model, in a small world | this change |
| Items taken, then a write that fails: the record of them was not kept, and the next sync put the stale copies over the server's newer ones | the overlay model, in 9 runs | this change |
| Open: an item that is deleted comes back from another device | the overlay model, in its first runs | skipped test |
| Settings changed on two devices before either syncs left them apart with no conflict: they were one item, which the second device replaced whole | the overlay model | this change (each setting is an item) |
| Latent: a read limited to a window of dates would drop a setlist another device moved out of it (the Worker does not limit reads yet) | the sync model with a window | skipped tests (#548) |

The contract tests found that the fakes were wrong in places (a team's server keeps no leader name; the model's first
dates were not dates the Worker accepts). Flaky tests (#556) were found by running the suite again and again, not by this.

## What the work was

Almost none of it was writing properties. It was these.

- **Generators.** A property that never produces the case cannot find the bug. The lost-answer bug was missed by 2,000
  runs of the full world, because the first generator never set a field back to its starting value (a revert could not
  happen) and the world had too many fields for a pattern of four steps to come up. Two changes found it: values that
  include where a field began, and a **small world** (one setlist, two fields) where a few steps in a row are likely. Give
  every kind of step a chance; include the starting values; run a small world and a large one.
- **A partition for "no edit lost".** When devices change different things, nothing may be lost: so each thing is given to
  one device (by turns, in the order it is first used). When they share things, only weaker properties hold (every value
  is one that was written; nothing differs without a conflict being told). Both are properties; neither replaces the other.
- **An oracle that is not the code.** The model needs a server, and a fake is only its author's reading of the real one. The
  contract test is what makes the fake worth using: the same random operations go to the fake and to the Worker's handler.
  Breaking the fake on purpose, several ways, must fail it.
- **Faults modelled on purpose.** A request that never arrives is easy; a request that arrives and whose answer is lost is
  not, and was the bug, twice. Lost answers, failed reads, going offline and restarting are actions of their own.
- **Properties that are checked.** A property can be too weak. Mutation testing a module with its properties showed which
  were (the merge: 82% at first, 98% after adding conflicts, a field removed and where a new entry goes). Where a mutant
  survived, either it was equivalent or a property was missing.
- **A person for the policy.** The test finds that devices diverge; it does not know what should happen. Which convention
  a minor key's Nashville numbers use, and that an edit beats a delete, were decisions. They were taken in conversation and
  then written as properties.
- **Mistakes of the model itself.** Several failures were wrong expectations: `overwriteSong` takes the key back from the
  chart; a move of nothing leaves a chord as written; `fast-check` makes objects with no prototype. Reproduce a failure as a
  plain test before believing it.

## What it cost

- A harness for each part of the system that syncs: a fake, a contract test of the fake, and a model. The setlists' was the
  larger piece of work; the song library's reused the pattern, and still needed its own fake and its own rules (the hashes it
  compares by, the ETag it caches).
- Run time: the contract tests take about five seconds for 200 sequences; the setlists' model about a minute for 400 runs of
  each of its nine properties, and the song library's about fifteen seconds for 500, in a browser (the store needs IndexedDB). The defaults in the repository are small (40 runs) and
  seeded, so `just test` is the same every time; `CHORDLESS_FUZZ_RUNS`, `CHORDLESS_FUZZ_SEED` (Node) and `?runs=`, `?seed=`
  (browser) look further.
- A coverage script that merges the Node and the browser report counts a line's branches as the larger total and the larger
  hit count, so a browser test that runs code Node covered can make branches count as untaken. Write a plain test of the
  behaviour, or a loop where there was a callback.
- A machine that is busy kills the web server in a stress run of the end-to-end suite, and every test after it fails. Run
  such a thing on a machine nothing else is using.

## Writing one

1. State the rule in words first (a doc, or the head of the test), as a thing that is true of every input.
2. Find an oracle that is not the code: a round trip, a count, an order, a model, or the real server.
3. Write the generators so that every kind of step can happen, including putting a thing back as it was; add a small world.
4. Keep what a bug is as a plain test as well, and log it (`docs/test-catches.jsonl`, kept locally).
5. Break the code on purpose, a few ways, and check a property fails; or run Stryker on the module once.
6. Look at what survived.

## Not done

People and pad sets are not modelled.
The pure modules with strong oracles that were listed and not done: the ChordPro parser round trip, `chart-diff`, the
encodings (`base64url`, the invite code, the share bundle), capo and instrument pitch.
