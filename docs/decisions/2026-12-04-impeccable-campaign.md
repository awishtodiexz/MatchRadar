# MatchRadar improvement plan

The 17 Impeccable investigations covered the same Windows widget, with a fixture-backed WebView UI, shipping window sizes, both themes, and source inspection. The local reports and baseline images are under `verification/artifacts/impeccable`. Fixture tests exercise application behavior. Native delivery, window management and real provider availability require separate evidence.

## Design direction

Keep the ruled football scoreboard, the existing typefaces and the compact desktop window. Give team, score and match state first reading priority. Keep score positions stable across rows, reserve vivid change feedback for a confirmed update, and make secondary actions easy to find with mouse, keyboard and touch.

## Implementation order

| Priority | Component | Accepted work | Acceptance check |
|---|---|---|---|
| 1 | Shell, refresh and navigation | Distinguish a failed refresh from a fresh feed, identify an affected competition during a partial outage, preserve the last confirmed timestamp, and expose recovery. Restore list position and focus after Match Centre. Use one polite announcement for real score changes and keep periodic clock ticks quiet. | Fail refresh after success, recover, and exercise mixed-league failures. Open a match below the fold and return. Inject successive score changes and verify each announcement once. |
| 1 | Match rows and alert controls | Make repeated changes to the same score legible while preventing replay on remount. Keep a static changed-side cue under reduced motion. Give each match one intelligible accessible name. Confirm copy success and failure. Explain actual per-match overrides using the native delivery rules. | Two changes on the same side, back navigation, correction, missing clipboard, alert defaults and overrides. |
| 1 | First run and club management | Keep scores accessible during setup. Make browsing without following explicit. Keep the primary action reachable at minimum size, preserve draft choices across browsing, expose selected clubs and search results, acknowledge completion and keep retry possible. Show followed clubs first, make league browsing collapsible and confirm bulk unfollowing. | Complete and skip at 320×460, switch competitions, find a club outside the featured list, fail and retry a save, cancel bulk removal. |
| 1 | Match Centre | Distinguish unplayed time from measured zero in the pressure chart. Fix contrast on away-team goal labels, align pitch-player accessible names with visible names, give useful sparse-data states, and make commentary filters reachable with an ordinary pointer. Preserve provider facts. | Use live, complete and thin summaries. Inspect the chart cutoff, voice labels, filter access and both themes. |
| 2 | Table and ticker | Distinguish a successfully loaded empty table from an outage. Make qualification and follow states discoverable in both themes and high contrast. Clarify points, goal difference, form direction, and ticker lock/unlock actions. | Empty, error and populated tables, followed-team control, keyboard navigation and a 320×112 ticker. |
| 2 | List utility and efficiency | Align the search promise with its actual scope. Explain scheduled-only Upcoming where relevant and guide a quiet Live view to the next eligible fixture. Remove clock-driven card work where a small verified change preserves countdowns, freshness and midnight rollover. | Compare the production 120-row baseline with the same six simulated ticks. Verify filters, dates, and absolute and relative kickoff times. |
| 2 | Shared visual treatment after structure | Align score and action columns across statuses, constrain long status labels, visibly distinguish compact density, improve score hierarchy and functional microtype, and make actions discoverable without hover. Simplify inherited alert emphasis and duplicated section chrome. Strengthen light focus, search focus and Windows forced-colors treatment. Apply wider layouts only where they improve reading or browsing. | Inspect 320×460, 390×700, 600×1100 and the ticker in light and dark. Measure score alignment, density, focus visibility and overflow. |
| 3 | Independent verification | Run focused journeys during implementation, then integrated fast and browser checks. Use fresh independent Impeccable critique and audit workers on the changed application, resolve meaningful findings and recheck affected flows. | Report actual test results, visual evidence, any limitations and local Git status. |

## Decisions on conflicting findings

- The four matches under Live include one suspended match. Keep the explicit suspended group and accurate group counts. Cancelled fixtures stay outside scheduled-only Upcoming. Preserve chronological order and the Following filter.
- Keep Match Centre summary previews, direct row actions, the header pin and discoverable settings. Their placement serves different journeys. Remove wording that repeats facts without helping a decision.
- Give live scores stronger hierarchy while keeping full names readable. Distinguish selected, live, followed and recently changed through text, shape and placement. A global palette swap or a full typography rewrite would exceed the evidence.
- The dark keyboard ring and the light ring measure differently. Fix light focus and individual failed composite colors. A clean axe run on basic fixtures does not cover rich summaries or forced colors.
- Keep first-run optional and goal alerts opt-in by default. Copy must match native delivery semantics. Avoid new banners, animated charts, continuously ticking per-row freshness, automatic ticker changes and historical activity features.
- Production baseline at 120 rows was 6.75 ms median script time per simulated 30-second tick. The development-build traces identify repeated work but do not support a production CPU or interaction-latency claim. Defer virtualization and large state rewrites.
- Use the current product and design documents. Some workers relied on geometry or pixel sampling because they could not view screenshots. The final visual pass must inspect actual rendered images. Original adapt and clarify runs failed with provider 502s. Both retries delivered reports using the requested provider and model.

## Measured outcomes

- Score columns aligned across match states at 320, 390 and 600 pixels. Their right edges previously varied by 28 pixels. At 390 pixels wide, compact rows fell from 52.9 to 46 pixels while standard rows stayed at 54.
- At 320×460, the first-run club grid starts 326.4 pixels from the top, down from 456.8. Two club rows are visible immediately. The single-column list makes the card taller, with the remaining clubs reachable by scrolling.
- For the production fixture with 120 matches, median script time across six simulated 30-second clock ticks fell from 6.75 to 3.70 milliseconds on the test machine.
- The final audit prompted fixes for keyboard focus after refresh, score correction announcements, missing pressure data, lineup heading levels, forced-colors selection and the smallest row controls. Section styling follows the heading's purpose so changing its semantic level preserves the compact bench layout.
- The final critique identified three remaining small labels. The saved-score chip, results divider and pressure caption now render at 11 pixels. At 320 pixels the saved chip clears the team column by 6 pixels in both themes. A production browser test rejects the first Match Centre request and confirms the Retry action restores the stats.
- The minimum-width setup shows the featured club count above a single column of full names. This preserves readable club names and access to every pick through search or the league list. The narrow table keeps all six columns, uses club codes in collapsed rows and shows the full name when a row is expanded.

## Final verification

`npm run verify:fast` passed, including 512 unit tests, lint, formatting, CSS layer checks and the production build. All 182 browser tests passed against that build in Edge. The independent audit, critique, screenshots and command logs are stored locally under `verification/artifacts/impeccable`. These checks used fixture data and an injected desktop bridge. Native Tauri window and tray behavior, notification delivery, live ESPN service and screen-reader use were outside the verified scope.
