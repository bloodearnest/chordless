# Theme system

Colours, type and scale are CSS custom properties. They inherit through shadow DOM, so Lit components use
them without being told about the theme. `src/css/style.css` declares them (the light values on `:root`);
`src/js/settings/theme-manager.ts` (`themeManager`, a singleton) holds the theme definitions, sets the variables on
`<html>`, saves the choice in `localStorage` and follows the system's light/dark preference. A playground
with every control is at `/dev/theme.html` (`just serve`).

## Using it

In a component's CSS, use the variables and never a literal colour:

```css
.panel { background: var(--bg-secondary); color: var(--text-color); border: 1px solid var(--border-color); }
```

Sizes come from the text size, so they follow the user's setting and the device:

```css
.note { font-size: var(--font-ui); padding: calc(var(--font-base) * 0.5); }
```

The variables (the full list, with both themes' values, is `ThemeManager.themes` and `style.css`):

- **Surfaces and text:** `--bg-color`, `--bg-secondary`, `--bg-tertiary`, `--text-color`, `--text-secondary`,
  `--text-tertiary`, `--text-muted`, `--border-color`, `--border-light`, `--panel-bg`, `--panel-border`.
- **Header and buttons:** `--header-bg`, `--header-text`, `--button-bg`, `--button-hover`, `--button-text`.
  The header is the same navy in light and dark on purpose.
- **State colours:** `--color-primary`, `--color-success`, `--color-warning`, `--color-danger`, `--color-info`.
- **The chart:** `--chord-color`, `--cue-private-color` (pencil), `--cue-shared-color` (ink:
  docs/CUES.md), `--sheet-background`, `--sheet-text`, `--sheet-notice` (a lead sheet drawn as music:
  docs/LEAD_SHEETS.md).
- **Overlays and dialogs:** `--overlay-bg`, `--overlay-light`, `--modal-backdrop`, `--modal-bg`, `--modal-border`,
  `--modal-shadow`, `--hover-bg`, `--active-bg`, `--focus-ring`.
- **Tints** (a wash of the current text colour, for rows and borders): `--tint-subtle`, `--tint`, `--tint-strong`,
  `--tint-border`.
- **Type:** `--font-family-base`, `--font-family-lyrics`, `--font-family-chords`, `--font-family-cue`, and the sizes below.
- **The reader's chart colours** (below): `--lyrics-color` (set only while chosen; lyrics read
  `var(--lyrics-color, inherit)`), and the reader's colour in place of the theme's on `--chord-color`,
  `--cue-private-color` and `--cue-shared-color` while chosen.
- **Tints:** `--chord-tint-bg` and `--chord-tint-ink`; `--cue-tint-bg`, `--cue-tint-ink` (private) and
  `--cue-shared-tint-ink`, set only while a tint is chosen (below).

## Who a change is for, and what is active

Two things a control in the header says, in two ways that are never mixed (decided 2026-12-30):

- **Who has the change** is its *edge*. A warm edge under a button (`--header-everyone`, `forEveryoneStyles` in `shared-styles.ts`) means that what it
  changes is changed for everyone; it is the colour and the underline of a shared cue. What is the person's own has no mark. It is never by
  colour alone: the button's name ends "for everyone", the popups of the key and the tempo say "For everyone" over them, and a list of the person's own says "Just you". It is a
  token of its own, as the colours of cues are the reader's to choose.
- **Active** (a filled button) is for a *mode* that is on: edit mode (white) and the live icon (blue), and on the page the one chosen of several (blue). A value
  that is set is not active: a capo or a structure is read on its button.

**What is read in the header is what is pressed** (the owner, 2027-01-01): in edit mode the key, BPM, instrument pitch and capo each become a button where they
stand (`<musical-metadata-display>`), which opens its own popup; the time and the tuning stay text. So each has its own edge, or none: one box with them all said
that the capo was everyone's. The order is key, capo, time, BPM (the owner), with a tuning or an instrument pitch beside the capo: all of them are about the key. Putting all of a song back is in its details
(the Information button), in edit mode; each popup has the way back for its own value.

It is marked only where there is somebody else: not in a Personal space, a setlist received by link, or on a song added for oneself, nor for someone who cannot
change the setlist (`AccessController.changesForEveryone`). In a library, only what is saved is marked ("Edit song", which a setlist has in the dialog of the song's variants): a key there is only tried.

**Still to do:** the setlist's cards (key, order, removing), its details and note, and "Everyone" in the cue editor. They are on the page and
not the navy header, so they need a value for each theme.

## Text size

`--font-base-auto` is the device's choice: fluid between 16pt on a phone and 24pt on a tablet or desktop frame
(`clamp(16pt, min(3vw, 0.03 * var(--app-width)), 24pt)`). `--font-scale` is the user's own multiplier
(Preferences; `setFontScale`, 0.8 to 1.5, saved on the device). `--font-base` is their product, and the
semantic sizes derive from it: `--font-lyrics`, `--font-chords`, `--font-cue`, `--font-ui`,
`--font-ui-small`, `--font-icon`. Spacing that should keep the device's proportions is built on
`--font-base-auto`, so a larger text setting does not eat the screen.

## Settings rows

A setting is a row (`setting-row.ts`, with `settingStyles` from `shared-styles.ts`, inside a `<div class="settings">`): what it
is on the left, with a sentence under it where the label does not say enough, and its control on the right. A thin line is
between rows, not a box around each.

- **On or off is a checkbox** (`renderCheckboxSetting`), never a pill-shaped switch: a tick is read at a glance, without
  colour. A tap anywhere on the row turns it.
- **Anything else** is `renderSetting` with its control (a select, a number, a button), which goes under the words where there is
  no room beside them; `wide` always puts it there. `group` is for several controls under one label (the theme's buttons).
- A setting that belongs to the one above is set in (`indent`). While that one is off it is greyed, and its control disabled.
- A row is at least 2.75rem (44px) high, to tap.
- Where rows would make a dialog scroll on a phone, fold the lesser ones in a `<details class="setting-fold">` (the media player's
  settings do it with the click's and the pads'; `/media`, a page, which can scroll, shows them all).
- A state, not a setting (This device: the version, offline, storage) is `renderStatusRow` (`status-view.ts`): a heading, its badge
  with a word and why, and what can be done about it on the right.

The media player's settings, Preferences, the usage reports checkbox (the privacy page) and This device are made of these.

## Chart colours and fonts

The theme keeps the brand: backgrounds, the header and the app's own text are always the theme's. What is
read on a chart is the reader's to change (Preferences, "Appearance and accessibility", `readability-settings.ts`): the
colour of the lyrics, the chords, private and shared cues, a tint behind the chords and one behind
cues (never the lyrics), and a typeface for the lyrics, the chords and cues. The app's own
typeface (menus, buttons) is chosen with the theme and text size, in the same panel.

- **Colours are per theme** (`chart-colours.ts`): a JSON document for each, `chart_colours_light` and
  `chart_colours_dark`, holding only what the reader chose; anything else is the theme's (a tint: none). A
  colour that reads on the light paper rarely reads on the dark, so a choice in one theme does not touch
  the other.
- **The tint** is the one preset (yellow, a pale and a deep colour) or a colour of the reader's own. Before
  there was a set per theme, one `chord_tint` was chosen for both, with more presets; until a theme's
  colours are first saved, that is read in its place, and a preset that has gone becomes its own colour in
  each theme (`LEGACY_TINTS`), so nobody's chart changes.
- The colours are stored on the device and synced as the person's (`PERSONAL_PREFERENCE_KEYS`); the fonts and sizes
  are the device's and are not synced (a phone and a tablet are read at different distances), with
  `font_ui`, `font_lyrics`, `font_chords` and `font_annotations` (`preferences.ts`), which are the same in
  both themes; "default" leaves the stylesheet's (for cues, the handwriting). `applyAppearance()` (`appearance.ts`) puts
  the shown theme's on `<html>` as the variables above, at once and without a reload. The theme manager
  calls it whenever it sets a theme, with the theme's values, which a colour taken off goes back to.
- **Contrast** (`chord-tint.ts`, `tintColours`): text in the theme's own colour on a tint keeps that colour
  if it has 4.5:1 (WCAG AA), otherwise it is a dark or light ink that does. A colour the reader chose is
  kept as it is: the settings say when it is hard to read, but the choice is theirs.
- Private and shared cues differ in more than colour (`docs/CUES.md`), and the dialog says
  when the two colours are alike (`tooAlike`).
- **Changing them:** the panel has the app font, then the shown theme's colours in a row and a button to
  `chart-colours-dialog.ts`. It shows a section of a chart (a title, two lines of chords and lyrics, an
  cue of each kind), drawn with the page's own variables so it is what the charts show, and then a
  part each: Lyrics (colour, font), Chords (colour, highlight, font) and Cues (a colour for each
  kind, highlight, font). A colour is a swatch that opens the device's picker, with a reset icon after
  it (greyed while the colour is the theme's); a highlight is a swatch too, which shows the default
  (yellow) while there is none and turns it on when tapped, and None beside it turns it off. The pickers
  are in one column, and the resets and None buttons in the next, the same widths on every row, so they
  line up. "Reset all" puts back the
  theme's colours and the default fonts. Each change applies at once. Colours are only the shown theme's:
  to change the other's, switch to it (the theme buttons are in the same panel).
- `fonts.ts` has the choices: stacks of fonts a device already has, never downloaded, so they work offline.
  (A bundled face such as Atkinson Hyperlegible would be a dependency added to `package.json`.)
- Chord styles read `var(--chord-tint-ink, var(--chord-color))` and put the tint on the `.chord-text`
  inside `.chord`, so a chord that spills over the words after it is tinted too. A bar line and an invalid
  chord are not tinted.

## JavaScript

```ts
import { themeManager } from './theme-manager.ts'

themeManager.setTheme('dark')        // 'light', 'dark' or 'system' (follow the system)
themeManager.toggleTheme()           // Ctrl+Alt+M does the same
themeManager.getCurrentTheme()
themeManager.setFontScale(1.2)
themeManager.setVariable('chord-color', '#c0392b')
window.addEventListener('theme:change', e => { /* ThemeChangeEvent: theme, actualTheme */ })
```

`addObserver(fn)` / `removeObserver(fn)` are the same without an event. A component that draws on a canvas, or
otherwise cannot use a variable, listens for the change; everything else needs nothing. The theme manager is
loaded by its own early script in `index.html`, so the first paint is in the right theme.

## Adding to it

- **A variable:** declare it in `style.css` (light) and in both themes in `ThemeManager.themes`, then use it.
  Check it in both themes at `/dev/theme.html`.
- **A theme:** add an entry to `ThemeManager.themes` with every variable, and a button for it in the theme
  settings (`src/components/theme-settings.ts`).

## Troubleshooting

- *A variable does not update:* it must be set on `:root`/`<html>`, not on an element inside a shadow root, and
  the CSS must say `var(--name)`, not a copy of the value.
- *A shadow root ignores the theme:* an inherited property does not cross a `:host { all: initial }`.
- *The theme is not remembered:* `localStorage` can be blocked (a private window); the manager falls back to the
  system preference and logs a warning.
