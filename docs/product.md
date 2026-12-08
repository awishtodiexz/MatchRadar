# Product

## Platform

web

## Stack

Tauri 2 Windows desktop shell with a React 19 + TypeScript web frontend. The platform value is `web` because the interface layer is implemented as a web view; the shipping product is the Windows desktop application described below. Rust owns native windowing, persistence, networking, notifications and background refresh.

## Users

Football supporters who work or browse on a Windows desktop and want live scores across Europe's top six competitions (Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1) nearby without opening a browser or giving the match their full attention. Inferred from the product brief and repository: the primary user checks scores glanceably while doing something else, then opens a match only when the score, a favourite club, or an important incident earns attention.

## Product Purpose

MatchRadar keeps live scores, fixtures, results, match incidents, statistics, lineups, commentary, reminders and followed clubs in a compact Windows desktop widget. Success means the user can instantly understand who is playing, the score, the match state, and what changed, while trusting that live information is accurate and knowing when it is stale or unavailable.

## Positioning

A private, tray-first desktop companion: no account, no analytics, no API-key setup, preferences and cached data stored locally. It combines always-available glanceable scores with a genuinely useful compact Match Centre rather than acting as a browser shortcut or a superficial widget.

## Operating Context

Windows 10/11 desktop, often alongside other work. The app is a small always-on-top-capable window, a slim ticker, and a tray-resident background application. Users restore it with the tray icon or Ctrl+Shift+M, hide it rather than closing it, move between compact and expanded forms, and rely on desktop notifications for followed clubs and selected matches. Data comes from ESPN's unofficial public JSON endpoints and may be incomplete, delayed, rate-limited, or unavailable; the interface must distinguish confirmed live data from saved or stale data.

## Capabilities and Constraints

- Six competitions: Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1 (individually, in custom combinations, or all together).
- Fixture views: all, live, upcoming, results, and league standings.
- Match Centre: overview, key moments, match momentum, statistics, lineups, formations, and commentary.
- Follow clubs across all six competitions; filter to followed clubs; first-run onboarding and club search use a bundled club list plus cached provider clubs.
- Per-match alert controls, kickoff reminders, match-start alerts, and optional goal, red-card, and full-time alerts.
- Compact layout, slim ticker mode, always-on-top, start hidden, opacity, text size scaling (100%, 125%, 150%), light/dark/system theme, Celsius/Fahrenheit, 12/24-hour/system time, reduced motion, keyboard shortcuts, row menu actions, copy score, diagnostics, autostart, notifications, tray and single-instance behavior.
- Preserve live-score accuracy, desktop integrations, offline/saved-state honesty, keyboard access, screen-reader semantics and existing behavior contracts.
- Window sizes are small and variable; 390×700 is a central reference and 320px width must remain usable. The ticker is a much smaller strip.
- Crest and competition imagery comes from ESPN's CDN with local/initial fallbacks.

## Brand Commitments

Name: MatchRadar. Existing brand asset: radar-style mark in `public/logo.png` and native installer icons. Voice is direct, plain, calm and precise. The user has made “world-class football live scores”, “visual sophistication of premium sports broadcasting”, “simplicity of exceptional desktop software”, glanceability, and absence of generic AI dashboard clutter binding for this redesign.

## Evidence on Hand

Realistic local fixtures and browser bridges exist under `src/test-fixtures/`, `tests/fixtures/`, and `verification/`. README screenshots and product descriptions document current behavior. No testimonials, customer claims, analytics, benchmark claims, or commercial proof exist and must not be fabricated.

## Product Principles

1. Glance first: status, score, teams and important change must read before any secondary detail.
2. Live truth over decoration: freshness, stale/saved states and feed failures must remain explicit.
3. Broadcast clarity, desktop restraint: premium sports information design without television noise.
4. One object, many scales: the same match identity must survive ticker, compact widget, expanded detail and tray-driven restoration.
5. Every pixel earns its place: no generic dashboard cards, ornamental gradients, duplicate metadata or featureless filler.

## Accessibility & Inclusion

Keyboard operation, visible focus, screen-reader names that match visible content, reduced-motion support, WCAG-conscious contrast, and usable touch/pointer targets are existing product contracts and must be preserved.
