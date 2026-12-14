# MatchRadar on Windows

The scoreboard stays beside your work. The ticker shows one match at a time. Both use the same match data and alert preferences. Hiding the window keeps MatchRadar running in the tray. Choosing **Quit** stops refreshes and reminders.

Tauri 2 hosts a React 19 and TypeScript interface in WebView2. Rust manages the window, network requests, notifications, and local files.

## What the widget shows

- Six competitions: Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1 (individually, in custom combinations, or all together).
- Fixture views: all, live, upcoming, results, and league standings.
- Match Centre: overview, key moments, match momentum, statistics, lineups, formations, and commentary.
- Follow clubs across all six competitions; filter to followed clubs; first-run onboarding and club search use a bundled club list plus cached provider clubs.
- Per-match alert controls, kickoff reminders, match-start alerts, and optional goal, red-card, half-time, and full-time alerts.
- Compact layout, slim ticker mode, always-on-top, start hidden, opacity, text size scaling (100%, 125%, 150%), light/dark/system theme, Celsius/Fahrenheit, 12/24-hour/system time, reduced motion, keyboard shortcuts, row menu actions, copy score, diagnostics, autostart, notifications, tray and single-instance behavior.

## Data and alerts

ESPN's public endpoints can return late, partial, or corrected results. A missing score is not zero. When a refresh fails, MatchRadar can show the last confirmed score with a saved status. Statistics, commentary, and positions on the formation pitch depend on coverage for that match.

Competition icons ship with the app. Club crests load from ESPN's CDN and fall back to initials. MatchRadar saves preferences and cached data locally. Windows controls notification delivery and whether a banner appears.

See the [design guide](design.md) for layout and accessibility requirements and the [development guide](development.md) for verification steps.
