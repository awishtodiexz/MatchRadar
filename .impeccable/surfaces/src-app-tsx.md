---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/components/MatchCard.tsx","src/components/MatchDetails.tsx","src/components/TickerView.tsx","src/components/SettingsPanel.tsx","src/base.css","src/scoreboard.css"]
---

# MatchRadar desktop app surface brief

## Scope and visitor mode

Operate. Primary target: `src/App.tsx`; related targets: `src/components/`, `src/base.css`, `src/scoreboard.css`, ticker, settings, match centre and all compact/expanded desktop states.

## Audience, job, action and constraints

A football supporter working on Windows keeps MatchRadar nearby. The repeated job is glance-first checking: who is playing, score, minute/status, whether the data is current, and whether a followed club matters. Secondary actions are switching competition or fixture view, filtering to followed clubs, opening Match Centre, controlling alerts, refreshing, changing density/theme/window behavior, and collapsing to ticker. Small widths, variable height, keyboard access, screen readers, reduced motion, saved/stale data honesty and native desktop behavior are hard constraints.

## Direction contract

THESIS: The classified football results service rebuilt for a live desktop companion: a stable time-ordered score ledger with broadcast-grade numerals and one precise mechanical update moment. It refuses the generic dashboard feed of boxed cards, decorative panels and repeated metadata; the interface is a continuous results instrument whose familiar desktop controls stay familiar.

OWN-WORLD: The world is the football results service supporters grew up scanning — teletext/classified results discipline, modernised through premium broadcast typography rather than retro costume. Flat ink and porcelain grounds, crisp one-pixel rules, controlled-radius desktop rhythms, compact caps for section labels, state colour used semantically: electric pitch green for live, amber for degraded/waiting, red for cancelled/error, cool neutral for final/scheduled. Bahnschrift carries scores, minutes and measurement text; Segoe UI Variable carries labels, controls and body copy. The signature move is a single in-place flip of only the changed score digit; row geometry never moves.

STORY: Within one glance the supporter sees live matches first, exact score and minute, followed clubs without needing a filter, upcoming kick-off urgency, final results in a quieter voice, and whether the feed is confirmed, checking, saved or unavailable. Opening a match turns the same ledger into the full story: scoreboard first, then incidents, comparison, lineups and commentary. Settings and alerts stay precise desktop controls.

FIRST VIEWPORT: At 390×700 the shell opens on a narrow native title strip, then a competition selector and live-count line, then standard tabs. The list is one ruled scoreboard table, not cards: a fixed time/status column at left, two team lines with crests in the middle, a fixed right-aligned score/kickoff column at right, and an alert control only when meaningful. A sticky inverse `LIVE NOW` band marks the live group. The first visible live match fits fully above the fold with its minute, both teams and both scores legible without scanning.

FORM: Candidate 6 of the ordered grounded list: the modernised football results service/classified results ledger. seed: seed:c19bf9a0addd6ff4. Challenger verdicts: transit-map competitive on product clarity, not audience identity; split-flap competitive on product clarity, not audience identity; cassette, streaming wall, Metro tiles and Factory catalog declined. Named raises now binding: SPLIT-FLAP — columns never move during updates and only the changed digit flips; TRANSIT — compression removes lower-priority metadata before shrinking critical score/time type; STREAMING — exactly one focused or open match advances while ambient rows remain quiet; FACTORY — every state is encoded once, never duplicated as label plus decoration; METRO — controls are direct and unboxed unless grouping is functionally necessary; CASSETTE — every fixture window declares its finite end.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved decisions

None blocking. The user explicitly delegated the visual decision by requesting autonomous execution; no user-facing decision round was held.
