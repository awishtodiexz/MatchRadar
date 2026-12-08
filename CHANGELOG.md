# Changelog

All notable changes to MatchRadar are documented here. This project follows semantic versioning.

## [Unreleased]

## [2.0.0] - 2026-12-08

### Added

- Support for six competitions: Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1.
- Match momentum (attacking-pressure) chart in Match Centre Overview.
- Red cards show beside the club in live rows, the match scoreboard, its compact score and the ticker. Two or more show a number, and a card overturned by VAR disappears on the next update.
- A Text size setting in Appearance (100%, 125% or 150%), also on Ctrl+= and Ctrl+-, with Ctrl+0 to reset. Tabs that no longer fit scroll sideways instead of overlapping.

### Changed

- Persisted state uses snapshot format version 2, migrating unversioned and v1 data cleanly and refusing files from newer versions.
- Windows installers no longer allow downgrading over a newer installed version; uninstall first before installing an older build.
- Each match row has one action button, centred in the row. It shows the alert bell at rest and opens the menu, which now includes Match alerts.
- Competitions use their full names in the match list. Only the ticker keeps short codes.
- With several competitions selected, each day lists matches by kick-off time (results newest first) and every row names its competition. Settings > Appearance can group by competition instead. Simultaneous kick-offs keep a fixed order.
- A followed club's match is marked by its star only, without a tinted row.
- Match statistics use one colour per team, with the leading figure in bold, and percentage stats share the same split bar as every other row.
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
- Settings lists clubs under all six leagues instead of filing every club outside the Premier League under Champions League.
- Keyboard focus rings use neutral ink, so green is kept for live matches.

### Fixed

- The row menu and Match alerts open again in long lists. With 80 or more matches they opened off-screen and looked dead.
- Schalke 04 is no longer called Bayern in the table, and Nice is no longer called Valladolid.
- Match stats hide xG when the feed sends 0.00 for a match that had shots, instead of claiming goals "from 0.00 xG".
- The chances summary no longer credits a team with scoring an own goal, waits until a live match has enough chances to judge, and always gives the home figure first.
- VAR rows say what was given ("Penalty awarded") instead of "VAR review".
- Commentary no longer titles a won free kick "Pass" or "Dispossessed", repeats it beside its foul, or calls a conceded penalty an interception.
- Lineups say "On the bench" until full-time instead of "Unused substitutes".
- First-run setup and Settings can find every club in the five domestic leagues before their matches load, and Sturm Graz follows the club instead of the Austria national team.
- The ticker steps through live matches, the next day of kick-offs and your clubs instead of a month of fixtures.
- Broadcast channels are labelled as US listings.
- Letters such as g, j and y are no longer cut off in club and competition names.
- Club initials shown while a crest loads, or when it cannot load, fit inside their badge.
- The competition menu shows every league without cutting off the last one.
- The Live tab drops its green dot when a filter or search hides every live match.
- Long goalscorer names in the match header shorten to an initial and surname instead of being cut off.
- Commentary no longer repeats a foul when the feed spells a name without its accents, shows feed filler such as "Foul at 74'", or names a different fouled player than the description.
- Commentary rules are straight, and the doubled lines above Substitutions and Substitutes are gone.
- Points line up with the rest of the row in the table, and its competition menu lines up with the match list filters.
- Possession figures in Overview stay inside the row at 150% text.
- With live matches on screen, the footer shows the age of those scores instead of the oldest competition.
- Live scores appear as each competition answers, so one slow competition no longer holds back the others, and polling wakes at kick-off instead of up to five minutes later.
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
