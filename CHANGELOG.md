# Changelog

All notable changes to MatchRadar are documented here. This project follows semantic versioning.

## [Unreleased]

### Added

- A Text size setting in Appearance (100%, 125% or 150%), also on Ctrl+= and Ctrl+-, with Ctrl+0 to reset. Tabs that no longer fit scroll sideways instead of overlapping.

### Changed

- A search that finds nothing now explains which filter hid the result, and offers one click to search all clubs or the other competition instead of a dead end.
- The header now uses distinct icons for the slim ticker (a wide bar), hide to tray (a minus) and the pin toggles to a struck-through pin when always-on-top is off, so the two collapse-style controls are no longer easy to confuse.
- First-run setup hides the fixture filter bar while the club picker is on screen, leaving one search field and one competition choice.
- The ticker pin shows Pin or Pinned and announces whether the current match stays on screen.
- Live clocks and score changes use green. Selected tabs and controls use neutral ink.
- The match list keeps scores aligned across states and announces score corrections. Compact rows leave more fixtures visible.
- Key moments place home and away incidents on opposite sides of the minute. The pressure chart marks the unplayed part of a live match.
- First-run setup keeps club picks across navigation and failed saves. Settings groups the club catalog by league and confirms bulk unfollowing.
- The standings table explains qualification zones and distinguishes an empty season from a failed request.
- "Today" and "Tomorrow" group headings use the same date format as other days.
- The keyboard shortcut lists in Settings > App are ruled rows with their own headings instead of boxes.
- Day, live and competition bands in the match list no longer repeat a match count; the tab counts already give it.
- The Stats tab hides category chips that would only repeat All, and drops the "All statistics" label beside the team codes.
- Overview no longer links to the Stats tab from its stats card; the tab sits just above it.
- Settings drops intro lines that restated the tab name.

### Fixed

- Single-competition league headings in the combined view now match the styling of mixed days instead of falling back to sentence case.
- Up-next rows in an empty Live view use normal text colour so their live controls no longer look disabled.
- When the score feed fails, the Live tab shows a dash instead of claiming 0 live matches, and the footer says "Scores unavailable" with the age of the saved scores instead of "Offline".
- A failed start-up now says "Could not load your matches" instead of mentioning the widget state.
- Club search placeholders in Settings and first-run setup meet contrast requirements, and first-run club rows show initials while crests load.
- Champions League places and play-off places in the table no longer share one colour.
- Lineups and Commentary headings no longer skip a level, so screen readers can move through them in order.
- The statistics count, the Match Centre mini score status and the alert override badges are no longer smaller than 11px, and the override remove button is a full 24px target.
- The scrollbar thumb is visible again in the light theme.
- Selected fixture, Match Centre and Settings tabs reserve their bold width, so switching tabs no longer moves counts or the content below.
- Overview match statistics use the same away accent for bars and values.
- Standings rows show club initials while crests load; compact rows no longer leave a placeholder gap when no crest is available.
- The first-run completion message now receives focus reliably after saving.
- Stable scrollbar gutters and opaque sticky headers keep compact match, detail and settings views from shifting or showing blank overlap artifacts.
- Commentary and lineup controls keep usable spacing and alignment at compact widths.

## [1.1.2] - 2026-12-03

### Fixed

- Align frameless widget corners with native Windows 11 8px rounded corners (`DWMWCP_ROUND`) and suppress the duplicate DWM border stroke (#21).
- Blend header, fixture tabs, filter strip, date/kickoff group headings, Match Centre bars, and footer seamlessly with the panel opacity setting while keeping stuck scroll headers frosted and legible (#21).

## [1.1.1] - 2026-12-03

### Fixed

- Correct attacking pressure, commentary filters, ruled-out goals, statistics bars and match form.
- Improve alert controls, standings, freshness indicators and ticker recovery.
- Preserve cached results timestamps when refresh fails.


### Security

- Remove local Windows user-directory paths from installer builds and check the packaged executable before publishing.
- Update the development dependencies `cross-spawn` and `ws` to patched versions.

## [1.1.0] - 2026-12-03

### Added

- Premier League and Champions League standings with recent form, qualification and relegation zones, expandable club records, and links to matches.
- First-run setup for choosing a competition and following clubs. Find clubs by name or abbreviation in the fixture list.
- Open a specific match in the ticker and lock it in place from the match menu.

### Changed

- The redesigned scoreboard groups fixtures by date and shared kickoff time, highlights matches in progress, and shows dated upcoming fixtures when Live is empty.
- Match Centre has a new overview, clearer stat comparisons, interactive lineup pitches, and commentary filters and sort controls. It remembers the selected section and scroll position for each match.
- Updated the widget, Settings, app icon, and light and dark themes for a more consistent experience at narrow window sizes.

### Fixed

- Preserve the last confirmed score when ESPN sends an older fixture update. Mark saved scores when live confirmation is overdue and show when a kickoff is awaiting confirmation.
- Keep saved standings and match details visible when a refresh fails, with a clear retry action.
- Match Centre follows the visible fixture order. Returning from a standings match restores the expanded club and keyboard focus.
- Keep club selections after a failed first-run save and keep fixture filters usable in empty and error states.

## [1.0.3] - 2026-11-26

### Fixed

- Correct live match and fixture recovery across UTC midnight, postponed or cancelled fixtures, and matches that disappear while open in Match Centre.
- Announce kickoff and the first goal when ESPN first reports a match live with a non-zero score.
- Preserve repeated commentary events, order mixed commentary and key events safely, and parse scorers, own goals, initials, and assist text correctly.
- Keep predictor percentages summing to 100 and bound malformed match scores.
- Keep scheduled matches in the ticker through the kickoff confirmation grace period.
- Stop background detail and results polling while the widget is hidden in the tray or started hidden.
- Recover transient detail-cache and notification persistence failures instead of leaving stale or unsent state on disk.
- Prevent notification queue overflow from consuming alert baselines and flush acknowledgement or backoff saves after queue drains.
- Trigger reminders immediately when a match bell is enabled inside the reminder window.
- Keep manual refresh retries available after errors and separate the spinner from the cooldown state.
- Correct inverted form scores, `CF-L` and `CF-R` lineup rows, null-score finished matches, unchecked-competition empty states, and the duplicate local timezone badge.
- Close floating card menus on scroll and keep form tooltips inside narrow layouts.
- Disable Settings controls while settings are unavailable and hide the dead Retry button in browser preview mode.
- Restore ticker window size safely when resize fails and handle Windows DPI changes without clipping.
- Defer startup loading until native event listeners are registered and wake polling reliably after system resume.

### Changed

- Reduce persistence churn by batching live match-detail writes, writing first, final, and recovered details immediately, and pruning dead detail-cache entries before truncation.
- Reduce render and formatting work in match cards and previews.

### Internal

- Added 57 regression tests across Rust and React.
- Expanded browser, accessibility, concurrency, persistence, and benchmark verification.

## [1.0.2] - 2026-11-25

### Fixed

- Finished ticker matches now show final scores instead of stale kickoff times.
- Postponed and cancelled matches no longer present old kickoff times as current.
- Scoreless terminal matches expose their real status instead of a misleading score.
- Pre-match lineup copy now says lineups appear when announced.
- Team-code fallbacks no longer duplicate codes when crest images are unavailable.
- Settings saves now recover correctly after a failed reconciliation read.
- Refresh state remains consistent after backend mutex recovery.
- Windows startup rewrite failures are written to the durable provider log.

### Changed

- Background polling, notification, shortcut, window, and resume tasks are supervised.
- Notification delivery avoids redundant persistence writes while preserving retry durability.

### Security

- Removed the unused asset protocol from the Content Security Policy.
- Replaced broad Tauri permissions with the specific capabilities the widget uses.

## [1.0.1] - 2026-11-25

### Fixed

- Restore ticker mode after relaunch and return to the remembered expanded window size.
- Preserve ticker exit, list, Settings, and Match Centre focus reliably across refreshes and notification navigation.
- Show penalty shootout tallies and winners correctly on cards and in copied scores.
- Keep a failed refresh retryable while preventing successful repeated clicks from becoming silent no-ops.
- Rotate `provider.log` correctly on Windows when a previous rotated log already exists.
- Prune stale score-tracking state and bound match-detail metadata during long-running sessions.
- Version persisted snapshots and refuse to overwrite state created by a newer MatchRadar version.
- Harden snapshot recovery, atomic writes, notification queuing, alert expiry, and score freshness handling.
- Preserve cached fixtures, results, details, and user preferences across partial provider failures.
- Correct numerous accessibility, keyboard navigation, empty-state, compact-layout, and reduced-motion behaviors.

### Changed

- Reduce match-card rendering work and expose the rendering benchmark as `npm run verify:bench`.
- Improve Results, ticker, match-detail, and notification-navigation behavior across both competitions.
- Release tooling now reports installer provenance, checksum, tag state, and Authenticode signature status before publishing.
- CI and the local build now include formatting, strict Clippy, frontend, Rust, browser, accessibility, and native Windows acceptance coverage.

### Internal

- Added replayed ESPN scoreboard contract tests and expanded persistence, notification, ticker, reliability, motion, and browser journey coverage.
- Added a native Windows acceptance checklist and release documentation.

## [1.0.0] - 2026-11-12

- Initial public Windows release.
