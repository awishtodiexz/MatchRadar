# Designing for the MatchRadar widget

The default window is 390 by 700 pixels at 100% text size. Check the dark theme and standard layout first, then verify compact mode, the ticker, light mode, and enlarged text.

## Scoreboard

Keep the score in the same place as a fixture moves through kick-off, live play and full-time. A supporter looking back at the widget should find the same club and score without having to read the whole row again.

- Keep team names and crests together. Place the minute or match status next to the right-aligned score. Reserve space for the row menu even when its icon changes.
- Mark live matches with a green edge and a minute or status. Use a raised background for the selected tab so that selecting a filter never suggests a match is live.
- Give the winner more emphasis at full-time. Keep both sides equally prominent for a draw.
- Distinguish a saved score from a pending score. A saved score was confirmed earlier. A pending score has no complete result to display. Never fill in a missing goal count with zero.
- Keep the changed digit in its column during a goal or correction. With reduced motion enabled, the text must still explain what changed.

Compare the [dark scoreboard](screenshots/widget-dark.png) and [light scoreboard](screenshots/widget-light.png).

## Match Centre and ticker

The Match Centre header shows both teams, the score and the match state. When it scrolls away, show the compact score without shifting the tabs. The timeline identifies the player and team for each incident when the feed supplies them.

In statistics and momentum charts, blue means home and orange means away. Keep each team on the same side even when the lead changes. Compare the values as well as the bars. A tie needs equal emphasis and a missing value needs a visible gap or label.

The lineup pitch represents kick-off positions. If the feed cannot place the players, use a list. Separate used substitutes from players still on the bench.

In the ticker, keep the score between the teams and the controls below it. Keep the minute, update status and any event message readable without horizontal scrolling.

See the [match overview](screenshots/match-centre-overview.png) and [statistics](screenshots/match-centre-stats.png).

## Typography and accessibility

- Use Bahnschrift for scores and clocks, and Segoe UI for names and controls. Use the shared type scale in [the scoreboard stylesheet](../src/scoreboard.css) rather than copying sizes into individual views.
- Check 100%, 125% and 150% text with long club names. Let tab strips scroll horizontally before labels overlap. Keep the focused tab in view.
- Pair colour with text, position or an icon. Give icon buttons accessible names, keep keyboard focus visible and return focus to the trigger when a menu closes.
- Check keyboard navigation, empty lists, saved data, slow updates and failures as well as the live view. Use the [development guide](development.md) to run the browser and accessibility checks.
