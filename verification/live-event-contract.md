# How live events drive highlights and notifications

The widget and Windows alerts interpret the same match updates. They agree on what happened but can present it differently.

| Surface | Engine | File |
| --- | --- | --- |
| In-app visual (ticker, highlights) | TypeScript tracker | `src/liveEvents.ts` (`advanceLiveEvents`) |
| OS notifications | Rust planner + durable queue | `src-tauri/src/alerts.rs` (`plan`), `src-tauri/src/delivery.rs` |

Both engines consume the **same fixture suite**
`verification/fixtures/live-events/cases.json` via
`src/liveEvents.contract.test.ts` (Vitest) and
`src-tauri/src/contract_tests.rs` (`cargo test contract_tests`).
Every case asserts TS expectations, Rust expectations, and tags intentional
divergence with a policy code **P1–P8** below. A divergence without a code is
a bug in one engine, not a policy.

## 1. Canonical football fact model

One provider poll is reduced, per match, to these facts. Everything else
(labels, tones, body text) is surface rendering of this model.

| Fact | Definition | Notes |
| --- | --- | --- |
| `score` | `homeScore`/`awayScore`, both present or both absent | `null` = not reported yet (pre-kickoff placeholders are nulled by the provider). A delta exists only when baseline **and** current both have scores. |
| `status` | `scheduled \| live \| halftime \| fulltime \| suspended \| cancelled \| postponed \| unknown` | Provider-mapped; `fulltime` covers AET/PEN detail variants. |
| `period` | `1..5` (`5` = shootout) or absent | Drives extra-time/shootout phases on TS; Rust only uses status. |
| `clockSeconds` / event `seconds` | Match-clock seconds at poll / at event | TS recency exception only (P7). Rust body clock uses `detail` text. |
| `redCards {home, away}` | **On-field** dismissal counts per side | Missing (`None`) ≠ confirmed `0`. Rust counts are reconciled against the match summary (`red_cards.rs`): bench/subbed-off dismissals are excluded from the proven count. |
| dismissal identity tokens | Per-side sorted tokens behind the count, e.g. `a111@2400` (athlete id + dismissal clock) or `n<folded name>@<clock>` | Provider-built (`provider.rs::dismissal_token`). A side with any unnamed row has **no** usable signature. Rust runtime-only on `Match`; persisted copy lives in the baseline signature. |
| scoreboard events | `{id, kind, teamId, player?, minute, seconds, ownGoal, penalty, shootout}` | Provider IDs are content-derived: `{kind}:{teamId}:{athleteOrUnknown}:{clockKey}`. Goal rows are capped/sorted by provider. |
| summary events/scorers | TS-only enrichment (`MatchSummary`) | First-seen summary is primed, never replayed. |

**Goal-event identity is content-derived, never time-derived.** Neither engine
may put `now`, a poll counter, or a random value into an event ID (§4).

## 2. Event taxonomy map

| Provider / fact | TS `LiveEventKind` | Rust `NotificationKind` (plan ID) |
| --- | --- | --- |
| Goal (open play) | `goal` | `Goal` (`:score:H:A`) |
| Own goal | `own-goal` | `Goal` — body suffix `(OG)` only |
| Scored penalty | `penalty-scored` | `Goal` — body suffix `(pen)` only |
| Shootout conversion | — (excluded everywhere) | — (excluded; body enrichment skips `shootout` rows) |
| Single live goal rollback | `goal-disallowed` only with new disallowance evidence; otherwise `score-correction` | `ScoreCorrection` (`:correction:H:A`, "Score corrected") — see P3b |
| Side flip / FT or multi-unit drop | `score-correction` per dropped unit | `ScoreCorrection` — see P3a/P3c |
| Straight red (on-field) | `red-card` | `RedCard` (`:red:H:A`, body "Red card · …") |
| Second yellow (on-field) | `second-yellow-card` | `RedCard` — body label "Second yellow" only (P5) |
| Bench dismissal (named, count unchanged; unnamed staff; summary-proven) | `bench-dismissal` | — (no OS alert; counts are on-field only, P4) |
| Red overturned (count drop) | — (silent re-arm) | `RedCardCorrection` (`:red-correction:H:A`, "Red card overturned") if previously sent (P6) |
| Summary VAR decision | `var-decision` | — |
| Summary penalty missed/saved/awarded | `penalty-event` | — |
| scheduled → live | `kickoff` | `Start` (`:start`) — windowed, P8 |
| live → halftime; scheduled → halftime | `halftime` | `HalfTime` (`:halftime`) |
| halftime → live | `second-half` | — |
| period → 3/4 | `extra-time` | — (status stays `live`) |
| period → 5 / detail `PEN` | `shootout` | — (detail suffix on full-time body) |
| → fulltime (not `Forfeit`) | `fulltime` | `FullTime` (`:fulltime`) |
| → suspended / cancelled-abandoned | `suspended` / `abandoned` | — |
| Pre-kickoff reminder | — | `Reminder` (`:reminder`) |

Rust has exactly eight notification kinds (`model.rs::NotificationKind`); any
finer TS distinction must be either body text or visual-only (P5).

## 3. Cause and correction rules (normative)

Deltas are computed against the engine's own baseline (§5), never against the
previous *rendered* value.

### 3.1 Score increases

- **TS:** one transition per unit of delta, enriched from new scoreboard goal
  rows first (latest `delta` rows if more rows than delta), then new summary
  goal events, then new summary scorers, then synthetic `{match}:goal:{side}:{prev}->{cur}:{i}`.
  Simultaneous goals are ordered by event `seconds`, home before away on ties.
  Shootout rows never count.
- **Rust:** one coalesced alert per poll per match (P1) when the new scoreline
  increases the total high-water **or** the scoring side exceeds its previous
  value *and* its per-side ceiling, subject to the side-flip rule in P3a.
  ID is the new scoreline, so a batch
  `0-0 -> 2-0` alerts once as `:score:2:0`.

### 3.2 Score drops — cause classification

| Situation | TS | Rust |
| --- | --- | --- |
| **P3b** Single-unit drop while live | Use `goal-disallowed` and **NO GOAL** only when a new summary incident explains the drop. Consume that incident once. Otherwise use `score-correction`. | `"Score corrected"` (`:correction:H:A`) **only if the higher scoreline ID is in `sent_notifications`**; the higher sent ID is then removed. Otherwise silent. Either way the dropped side's ceiling resets to the new value (§3.4). |
| **P3a** Side flip (`1-0 -> 0-1`): one side drops, the other rises | Correct both sides unless a new goal event supports the increase. | If the total does not rise, only announce a goal with a matching scoreboard description. Otherwise correct the previously delivered score or stay silent. The dropped side's ceiling resets and its higher sent ID is removed. |
| **P3c** Multi-unit drop, or any drop landing on `fulltime` | `score-correction` × dropped units (never `goal-disallowed`) | One `ScoreCorrection` if the higher ID was sent (P6); ceilings reset per dropped side. |
| Drop with no sent higher ID (undelivered/queued) | TS still shows the visual correction (it has no delivery knowledge) | Silent reset; the queued higher alert becomes obsolete in `delivery.rs` and is superseded/removed. Re-scoring to the old value alerts again because ceilings reset. |

### 3.3 Dismissals

- **On-field increase** (count up, or same-count identity swap — §3.5):
  TS `red-card` / `second-yellow-card`; Rust one `RedCard` alert per poll,
  ID `:red:H:A` with current counts (P1).
- **Bench dismissal** (P4): a dismissal that does not reduce the side —
  unnamed scoreboard staff rows (provider-excluded from counts), named player
  with unchanged on-field count, or summary-proven bench dismissal.
  TS visual `bench-dismissal`; Rust never alerts (its counts are already
  on-field-only after `red_cards.rs` reconciliation).
- **Overturn** (count drops): TS is **silent** — it prunes the side's seen
  card keys (also pruning when scoreboard event IDs disappear), which re-arms
  the baseline so a later legitimate dismissal — even of the *same player* —
  alerts again. Rust emits `RedCardCorrection` ("Red card overturned ·
  Reds H:A") **only if** the higher `:red:` ID was sent; it removes that sent
  ID and resets the dropped side's red ceiling to the current count (P6).
  An undelivered red that is overturned produces no correction on either
  surface and is removed/superseded in the delivery queue.
- **Simultaneous overturn + opposite dismissal:** both surfaces emit the new
  dismissal; Rust additionally emits the correction (order: red, then
  red-correction).

### 3.4 Ceilings and re-arming (Rust) / seen-keys (TS)

- Rust keeps `high_water` (total), `home_high_water`, `away_high_water`, and
  per-side red ceilings = max ever confirmed. A confirmed drop resets **only
  the dropped side's** ceiling (and the total high-water when any reset
  fires). This is what lets a re-scored goal after a disallow alert again
  without replaying unchanged scores.
- TS keeps `seenCardKeys` (`{side}:p:{folded player}` / `{side}:m:{minute}`).
  Keys survive unrelated polls; they are pruned when the side's count drops or
  its scoreboard event IDs disappear. Pruning is the TS re-arm mechanism.

### 3.5 Same-count dismissal identity swap

Count stays `1 -> 1` but the dismissal token changes (one dismissal overturned,
a different player sent off):

- **Rust:** if `count == ceiling`, a stored signature exists, and the incoming
  signature differs, the current `:red:H:A` ID is removed from
  `sent_notifications` and the red alert re-emits **once** with the same
  counts ID. Repeats of the new signature stay silent. No signature (unnamed
  rows / legacy save) ⇒ falls back to raw count ⇒ no re-alert.
- **TS:** the replacement scoreboard event has a new provider ID, so it is
  emitted as a new transition; disappeared-ID pruning drops the old player's
  keys. Known heuristic consequence: a *named* replacement at unchanged count
  is classified `bench-dismissal` by the count-based rule (P4), unlike Rust.
  Fixture case `11-same-count-identity-swap` pins this actual behaviour.

## 4. Identity and determinism

- **No `now` in IDs.** TS transition IDs are content-derived:
  `{match}:{providerEventId}`, `{match}:summary:{summaryEventId}`, or
  synthetic `{match}:{kind}:{side}:{prev}->{cur}:{index}` with the provider
  confirmation time appended when available (`scoreUpdatedAt` in milliseconds).
  Rust notification IDs are `{match}:score:H:A`, `:correction:H:A`,
  `:red:H:A`, `:red-correction:H:A`, `:start`, `:halftime`, `:fulltime`,
  `:reminder` — all functions of match + facts only.
- **Dedup:** TS drops a draft whose ID is already in kept transitions or the
  current batch (recent window 3 min). Rust drops any alert whose ID is in
  `sent_notifications` (recorded only after native delivery succeeds) and
  de-duplicates within a batch. Re-polling an unchanged match emits nothing
  on both surfaces (TS additionally returns the identical state object).
- **Oscillation:** TS dedupes identical events and synthetic replays with no
  new confirmation time. Rust re-arms the goal after a drop, and can correct
  a second delivered goal at the same score. See cases `06*` and
  `a_second_var_overturn_to_the_same_score_still_corrects_the_new_goal`.

## 5. Baseline, priming, restart epoch, staleness

### 5.1 Priming (first observation never alerts)

- **TS:** unhydrated tracking, an unseen match, or a first-seen summary primes
  silently (baseline = current facts, no transitions).
- **Rust:** a match with no baseline establishes one silently on first
  `plan`. Subscribing/muting later re-primes unless the existing baseline is
  confirmed-fresh (≤5 min, same score+status, not stale) — `prepare_preferences`.

### 5.2 Restart epoch

- **Rust:** `prime_restart_baselines` sets `priming = true` on baselines of
  **active** matches only (`live|halftime|suspended`). The first post-restart
  `plan` consumes priming silently (even if the score changed while closed)
  and re-arms; the *next* change alerts normally. Scheduled baselines and
  `sent_notifications` are untouched.
- **TS:** a fresh mount is a new tracking epoch — first advance primes
  silently, exactly like a cold start. There is no persisted TS baseline.

### 5.3 Staleness (5-minute confirmation freshness)

- **Rust:** a stale match (`score_stale`) is skipped entirely — baseline not
  advanced. Otherwise goal/red/halftime/fulltime require `fresh_score`
  (baseline `seen_at` ≤5 min ago); start allows the outer ≤10 min `fresh`
  window. `delivery::keep_baselines_warm` re-stamps `seen_at` during short
  failed cycles only while the per-match confirmation (`scoreUpdatedAt`) is
  ≤5 min old, the match is not stale, and the baseline is ≤10 min old; warming
  stops at the 5-minute confirmation boundary, so an outage longer than the
  goal window genuinely expires instead of replaying history.
- **TS:** An explicitly invalid or future confirmation cannot displace a
  confirmed score or establish a lower bound for future polls. A cold cache
  with such a timestamp is treated as stale. On a backward clock step, discard
  cues now in the future and compare against valid confirmations only. When
  the provider corrects the player on the same goal ID, team and goal type,
  update the attribution without creating a second cue.
- **TS:** `RECONNECT_WINDOW_MS = 5 min`. A long gap — confirmation gap
  (`scoreUpdatedAt` delta >5 min), wall gap (`now - lastFreshAt > 5 min`), or
  stale-then-recovered after >5 min / never-fresh-after-stale — suppresses
  **all** transitions for that poll and resyncs the baseline.
  Two match-clock exceptions refine this (P7):
  1. **Fresh-clock exception:** across a long gap, a *scoreboard* goal whose
     event `seconds` is within `clockSeconds - 150s` still emits (only those
     goal drafts; everything else is suppressed).
  2. **Historical suppression:** on a short stale recovery, a goal event more
     than `240s` behind `clockSeconds` is not celebrated.
  Rust has no match-clock exception: its decision uses baseline age only
  (cases `14b`, `14c` pin both directions of this asymmetry).

## 6. Ordering and followed-team priority

- **Within a match (TS):** start phases → score drafts → cards → summary
  drafts → end phases. Goal drafts are reordered chronologically by event
  `seconds` (home before away on ties); other drafts keep insertion order.
  `seq` is assigned in emission order.
- **Within a match (Rust):** reminder → start → goal/correction → half-time →
  red → red-correction → full-time (full-time is planned in a second block
  gated on `full_time`).
- **Across matches (Rust):** deterministic stable sort — followed clubs first,
  then subscribed-only, then match ID; per-match order preserved. The delivery
  queue re-applies the same priority when claiming bounded slots (followed
  first). One ID per event regardless of eligibility.
- **Across matches (TS):** `seq` follows the caller's match-array order;
  the ticker's event-hold prefers followed teams
  then newest `seq` (10 s hold), and fixture rows use the newest
  transition for emphasis and accessible descriptions. Historical incidents
  stay out of the list. The clock and score keep their two-line layout.

## 7. Intentional policy differences P1–P8

These are **surface policies, not semantic disagreements**. Do not "fix" one
engine to match the other on these points without updating this contract and
the fixture tags.

| Code | Policy |
| --- | --- |
| **P1** | **Granularity.** TS: one transition per fact/unit (multi-goal batch = N goals, corrections per unit). OS: one coalesced notification per match per poll for goals (current scoreline ID) and one for reds (current counts ID). |
| **P2** | **Ordering & priority.** TS `seq` = match-array order, goals chronological. OS cross-match order = followed > subscribed > match ID (stable). The ticker applies followed-first at display time (§6). |
| **P3** | **Score-drop cause labels.** P3a side-flip: distinguish a supported new goal from a correction. P3b live single drop: require evidence for **NO GOAL**. P3c FT/multi-unit drop: TS `score-correction` per unit. OS corrections require previous delivery. |
| **P4** | **Bench dismissals are visual-only.** TS surfaces `bench-dismissal` and infers it from *"named red + on-field count did not increase"*, unnamed rows, or summary proof. OS counts are on-field-only (summary-reconciled), so bench dismissals never alert. Consequence: a same-count named replacement is TS-`bench-dismissal` but OS on-field red (§3.5). |
| **P5** | **Taxonomy surface.** TS distinguishes `second-yellow-card`, `own-goal`, `penalty-scored`, `var-decision`, `penalty-event`, phases. OS `NotificationKind` is coarse (8 kinds): second-yellow/OG/penalty appear only as body text; VAR and missed-penalty summary events have no OS kind. |
| **P6** | **Correction alerts are delivery-gated on OS, silent-visual on TS.** TS overturned reds emit nothing (prune + re-arm); OS emits `RedCardCorrection` only when the higher `:red:` ID was actually sent, removing it and resetting ceilings. Score corrections follow the same sent-gating (P3b/c). Undelivered corrections are silent resets on OS and are cleaned up by the delivery queue (`still_relevant`). |
| **P7** | **Staleness clocks.** TS uses confirmation time (`scoreUpdatedAt`), wall time, stale flags, **and** the match clock (≤150 s fresh exception; >240 s historical suppression). OS uses baseline `seen_at` age only (5 min score / 10 min outer), warmed during short retries by `keep_baselines_warm`; stale polls do not advance the baseline. No OS match-clock exception exists. |
| **P8** | **Eligibility & windows.** OS requires followed-or-subscribed eligibility: a per-match mute overrides followed; a per-match On overrides club defaults and bypasses reminder/start/goal/half-time switches, but full-time and red cards still require their global switches. `start` also requires the kickoff window `[kickoff−5m, kickoff+30m]`. A `Forfeit` detail never alerts on OS. TS tracking is unconditional (any scheduled→live emits `kickoff`); UI settings (`liveEventHighlights`, `followedOnlyHighlights`, followed/subscription sets) gate display instead. |

## 8. Fixture suite (`verification/fixtures/live-events/cases.json`)

Schema (abridged): each case has `id`, `title`, `policies` (P-codes, possibly
empty), optional `rust` settings (`followed`, `subscribed`, `muted`, `goals`,
`halfTime`, `fullTime`, `redCards`, `starts`), optional
`sentNotificationsBefore`, and `steps`. Each step carries the full provider
`match` snapshot, `atMinutes` offset from `2026-10-28T12:00:00Z`, optional TS
`summary`, optional Rust-only `redSignatures`, restart flags
(`primeRestartBefore`, `tsFreshMount`), `deliver` (record Rust IDs as sent
after planning), and expectations: `expectTs` (`kind` + optional `side`,
`player`, `idContains`, in emission order), `expectRust` (exact ordered plan
IDs), optional `rustBodyContains`, and optional Rust baseline assertions
(`expectBaseline`).

Run: `npx vitest run src/liveEvents.contract.test.ts --configLoader runner`
and `cargo test --manifest-path src-tauri/Cargo.toml contract_tests`.
Both runners must pass on the same file, unmodified.
