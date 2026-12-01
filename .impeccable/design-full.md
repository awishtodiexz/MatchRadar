---
name: MatchRadar
description: Compact live football-results ledger
colors: {ground: "#111317", surface: "#161920", raised: "#1c2029", text: "#f3f4f6", muted: "#9ca3af", live: "#22c55e", warning: "#f59e0b", danger: "#f87171", paper: "#ffffff", paperSubtle: "#f4f5f7", ink: "#111827", emerald: "#137336"}
typography: {scoreboard: {fontFamily: "Bahnschrift", fontSize: "22px", fontWeight: 700}, body: {fontFamily: "Segoe UI Variable Text", fontSize: "12px"}, label: {fontFamily: "Segoe UI Variable Text", fontSize: "12px", fontWeight: 600}}
rounded: {control: "8px", panel: "10px", shell: "12px", pill: "999px"}
spacing: {unit: "4px", gutter: "14px"}
components: {icon-button: {textColor: "{colors.muted}", rounded: "6px", size: "30px"}, tab-active: {textColor: "{colors.live}", typography: "{typography.label}"}}
---



# MatchRadar design system

## Direction: the ruled scoreboard

MatchRadar is a live results ledger for a desktop edge-of-screen companion, not a dashboard of cards. The interface behaves like a modern classified football results service crossed with a broadcast scoreboard: stable rows, fixed columns, precise numerals, crisp rules and almost no decoration.

The product promise is glanceable truth. A supporter should know the competition, match state, teams, score and freshness before noticing the interface itself.

## Non-negotiables

- Columns do not move when scores refresh.
- Exactly one surface may feel active or live; ambient rows stay quiet.
- State is encoded once. Live green belongs to the state/minute and the live section strip, not duplicated over every element.
- Compression removes metadata before team names, scores or state numerals shrink.
- Fixture windows communicate their finite end.
- Saved and stale data is visibly different from confirmed live data.
- Motion explains a change; it never animates row geometry.

## Colors

Dark is the primary use scene because the widget sits beside other work for long periods. Light is porcelain rather than a simple inversion.

| Role | Dark | Light | Use |
| --- | --- | --- | --- |
| Ground | `#111317` | `#ffffff` | Flat application ground |
| Subtle ground | `#14171d` | `#f4f5f7` | Ruled section strips and quiet grouping |
| Solid surface | `#161920` | `#ffffff` | Header, tabs, footer and opaque menus |
| Raised surface | `#1c2029` | `#f1f3f5` | Controls, badges and subdued grouping |
| Text | `#f3f4f6` | `#111827` | Primary reading |
| Muted | `#9ca3af` | `#4b5563` | Metadata and inactive labels |
| Faint | `#8b93a1` | `#5b6574` | Beaten teams and tertiary data |
| Live/action | `#22c55e` | `#137336` | Live state, active control and positive emphasis |
| Live ink | `#052e16` | `#ffffff` | Text on filled live strips |
| Warning | `#f59e0b` | `#9a5500` | Suspended, postponed, waiting and saved states |
| Danger | `#f87171` | `#c62828` | Cancelled, destructive and error states |
| Rule | white at 8% or 15% alpha | `#e5e7eb` or `#d1d5db` | One-pixel table and section rules |

Color rules:

- Use semantic color sparingly and pair it with text or position.
- Never use gray secondary text on a colored strip; use the strip's ink color.
- Avoid decorative gradients in the product. The lineup pitch may use subtle mowing stripes because they carry meaning.

## Typography

Two voices only:

- **Bahnschrift** for scoreboard numerals, fixture minutes/status, statistical data, badge fallbacks and other compact measurement text. It is Windows-native (the widget only ships on Windows), variable-weight, and needs no bundling.
- **Segoe UI Variable Text / Segoe UI** for body copy, descriptions, settings and dense desktop controls.

The scoreboard voice is condensed because fixture data must align in narrow columns without becoming monospace machinery. Numerals use tabular variants wherever scores, clocks or statistics repeat. Bahnschrift renders tabular figures with uniform advance but uneven ink distribution (a `1` carries far less mass than an `8`), so large structured scores use `ScoreLine`’s measured ink-mass compensation; do not replace it with a static translation or fixed-width digit lanes.

Roles:

- Brand: Segoe UI Variable Text 13/1, 800, uppercase, slight positive tracking. The product name stays quieter than the competition and live state because the user opened the app intentionally.
- Competition and view controls: Segoe UI Variable Text 11–13px, 600–800 weight; uppercase only where the control already reads as a short label.
- Tabs/section strips: Segoe UI Variable Text 11–12px, 600–700 weight, compact caps for group strips and sentence/compact case for controls.
- Fixture minute/status: Bahnschrift 13–15px, 700, uppercase.
- Fixture score: Bahnschrift 22px, 700, right-aligned tabular numeral.
- Detail score: Bahnschrift 40–45px, 700, tight line height.
- Team rows: 12–13px body, 560–650 weight.
- Metadata: 11px body. Do not go below 11px for functional copy in the normal widget.

Dense desktop software justifies a smaller body floor than content web pages, but primary team, score, status and metadata must remain legible at 320px without zoom. Long copy uses normal sentence case and generous line height.

## Shape, spacing and depth

- Radius is purposeful and restrained: 6px small controls, 8px controls, 10px panels, 12px at the shell edge, and pills only for persistent pill-shaped state.
- Spacing uses the existing 4px scale: 4, 8, 12, 14/16, 20. The widget gutter is 14px at 390px and 10–12px in compact/narrow forms.
- Rules replace card chrome. Sections are separated by one-pixel horizontal rules and inverse strips, not nested boxes.
- Depth is reserved for floating menus and the shell itself: offset, soft shadows only.
- Focus rings use the live green and remain visible in both themes.

## Components

- **Buttons** are direct desktop controls. Text and outline buttons use small controlled radii, visible labels and live-green focus; destructive or unavailable actions use semantic color rather than extra decoration.
- **Icon buttons** are 30px square in the normal shell, smaller only where compact density requires it. Hover uses a faint surface tint; pressed semantic states use color and, where useful, a quiet accent tint. Disabled controls lower opacity without disappearing.
- **Selects, inputs and toggles** stay native-feeling and compact. They use the same border, surface, radius and focus tokens rather than inventing a separate form language.
- **Tabs** are scoreboard caps with a ruled baseline. The active tab uses live green text and a green rule; inactive tabs remain muted but legible.
- **Fixture rows** are not cards. They are continuous ledger rows with stable columns, one-pixel separators and a faint hover tint.
- **Badges and crests** sit inside small lightly rounded containers only where contrast requires it. Initial fallbacks use the scoreboard voice.
- **Menus and popovers** are opaque, flat and ruled. Choices are rows, not nested cards; the selected choice uses accent color or a restrained leading accent treatment.
- **Key-value tables** use fixed numeric columns, tabular numerals and ruled separators. Important comparison values may use live green; neutral values remain ink or muted.
- **Empty states** center in the available ledger space, use one compact heading, one sentence of recovery copy and at most one primary recovery action.
- **Loading skeletons** are static row-shaped placeholders that echo the content geometry. They do not shimmer or animate ambiently.
- **Error and stale-data banners** are ruled strips with explicit recovery copy. Warning and danger colors always carry meaning and are never decorative.

## Fixture ledger

The fixture list is the signature surface.

1. A sticky competition/view index sits above the ledger.
2. Live matches sit under a filled green `LIVE NOW` strip. Other dates use quiet ruled strips.
3. Every row uses three stable columns:
   - left: minute, kickoff or compact status;
   - centre: two team lines with crests;
   - right: two aligned score numerals or a countdown.
4. Row separators are one-pixel rules. Row hover is a faint tint only.
5. The alert bell is present but quiet until hover/focus or when it carries a non-default state.
6. Followed clubs use a small green star directly after the team name.
7. Beaten full-time teams step back in color; the winner remains primary.
8. Long statuses use standard compact football abbreviations (`SUSP`, `PPD`, `CANC`) visually while accessible names keep the full meaning.

## Score-change motion

The only authored update motion is a single in-place flip of the score digit that changed. It lasts about 520ms, uses an exponential ease-out, and never moves the row. The changed digit also takes live green briefly. Reduced-motion mode disables the flip while preserving the color/state feedback.

Routine controls transition color/background in about 120ms. There are no repeated entrances, parallax effects or ambient animations.

## Match Centre

Match Centre continues the ledger rather than becoming a separate marketing page.

- The scoreboard comes first: crests, names, dominant score and one state label.
- Live detail uses a thin green top rule, not a glowing hero. Hero club names keep word-boundary wrapping; narrow widths scale the score/time down and center the follow action beneath the name rather than breaking a club name mid-word.
- Section tabs are compact scoreboard caps with a green active rule.
- Overview content is a sequence of ruled sections: key moments, a short match-stats snapshot, match information, predictor/form/leaders when supplied. League positions live in the match header pill and the `Table` standings view instead of a second card.
- Incident rows share one left minute rail in both halves rather than mirroring home against away.
- Incident rows are chronological and side-aware. Scores after goals are small filled green chips.
- Statistics keep a sticky two-team header, aligned numeric columns and precise comparison bars.
- Lineups use broadcast shorthand in team tabs while retaining full club names in accessible labels. The formation pitch is deep green with thin markings, compact shirt markers and event markers.
- Commentary favors minute, event type, team and copy in a stable reading measure.

## Settings and alerts

Settings remain familiar desktop controls, but use the same ruled hierarchy. Toggles are compact controlled-radius controls, section headings use the scoreboard voice, and explanatory copy stays sentence case. Alert menus are flat opaque popovers with direct ruled choices and no decorative cards.

Empty states are centered in the remaining ledger space rather than floating at the top. Loading skeletons echo the fixture-row geometry with static ruled placeholders; they must remain legible as loading without shimmer or ambient motion.

## Ticker

Ticker mode compresses the same object rather than inventing a new visual language: small header controls, two team columns, central Bahnschrift score, compact status metadata and no rounded floating card. It must fit the slim window without horizontal scrolling.

## Browser surfaces

Selection uses live green with correct ink. Carets use live green. Scrollbars are thin and drawn from the palette. Focus rings are consistent across keyboard paths. These details are part of the system, not browser defaults.

## Assets and provenance

- Bahnschrift ships with Windows 10 and later, so no font files are bundled; the fallback chain is `Arial Narrow` then a generic sans. It is a variable font, so the 650/700 weights used across the ledger render as designed.
- `public/logo.png` and the native icons use the same green radar mark; the black icon tile remains so the mark survives light and dark desktops.
- Club crests and competition badges are loaded from ESPN's CDN when available; local initials/glyph fallbacks remain offline-safe.
- No AI-generated raster imagery is part of the product UI.

## Implementation ownership

`src/app.css` declares the cascade order as `base` then `scoreboard` and is the only stylesheet imported by `src/main.tsx`. `src/base.css` owns the browser reset, shell layout, structural geometry and shared behavior. `src/scoreboard.css` owns design tokens, theme color, typography, visual states and the ruled-scoreboard treatment. New visual rules belong in the scoreboard layer; do not reintroduce card chrome through one-off component styles.

## Verification matrix

The design must be inspected with realistic football data in:

- 320×460 and 320×700;
- 390×460 and 390×700;
- dark and light;
- normal and compact density;
- opaque and translucent panels;
- home, settings, Overview, Stats, Lineups and Commentary;
- live, half-time, suspended, scheduled/countdown, full-time, postponed/cancelled, saved/stale, empty and error states;
- ticker height and keyboard/screen-reader paths.

A pass requires no horizontal overflow, stable columns, legible first-live-match content above the fold, visible focus, accurate status semantics and reduced-motion behavior.
