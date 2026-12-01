# Redesign cleanup decision log

Date: 2026-12-01

## Definition of done

The cleanup is done when the broken club crest IDs are fixed, every current Champions League league-phase club is represented in the bundled club data, the stylesheet cascade has explicit ownership, foreign design-exploration artifacts cannot be committed accidentally, product and design documentation match the implementation, README imagery shows the current UI, and the fast, browser and Rust verification suites pass.

## Scope and rigor

Scope: club data, stylesheet architecture, agent-artifact ignores, product/design documentation, README image generation and verification scripts. Rust application code was not changed. Rigor was high because the shared worktree already contained a large uncommitted redesign and the CSS cascade affects every surface.

## Decisions

1. Keep the bundled club list broader than one season. It drives club search, onboarding and stable short codes, so removing clubs that are not in the current league phase would reduce coverage. The fix is to correct wrong ESPN IDs and add missing current league-phase clubs.
2. Treat the two stylesheets as an intentional cascade rather than flattening them mechanically. `src/app.css` now declares `base` before `scoreboard`; `src/base.css` owns reset and structure, while `src/scoreboard.css` owns tokens and visual treatment.
3. Remove only base CSS declarations that are provably redundant. A declaration was removed only when every selector in its comma-separated rule had the same property later in the same at-rule context in the scoreboard layer. This removed 27 declarations and 5 empty rules. The remaining same-selector overlap is deliberate layer refinement, not dead code.
4. Keep `.impeccable/config.json`, `.impeccable/design-full.md` and `.impeccable/surfaces/src-app-tsx.md` as design-system artifacts because the design tooling reads them. Ignore reference imagery, temporary decision state, mocks, questions and reviews so foreign exploration artifacts cannot be committed accidentally. `.audit`, `.empryo` and `.claude` remain local-only.
5. Keep `PRODUCT.md` platform as `web` because the Impeccable schema allows only web, ios, android or adaptive and the interface is a web view. Added a Stack section so future agents do not mistake it for a hosted web product.
6. Regenerate README imagery from the current UI. The capture fixture now includes completed recent results so the widget screenshot represents normal use instead of a mostly empty list. The banner uses the implemented `#111317` and `#22c55e` palette and no unsupported registered-trademark mark.

## Verification

- ESPN crest probe: 76 bundled club rows, 0 duplicate IDs, 0 failing crest IDs.
- ESPN Champions League standings comparison: 36 current league-phase clubs, 0 missing from bundled club data.
- `npm run verify:fast`: passed, including CSS layer check, formatting, lint, 402 frontend tests and production build.
- `npm run verify:ui`: 128 browser tests passed, including accessibility coverage.
- `cargo test --locked --manifest-path src-tauri/Cargo.toml`: 268 tests passed.
- `cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings`: passed.
- Render inspection: regenerated dark widget screenshot, light widget screenshot, Match Centre screenshot and README banner were opened and checked visually.
- Impeccable mechanical detector: no findings.

## Remaining constraints

The redesign remains uncommitted because commits require an explicit user request. Local agent-state directories still exist on disk for safety, but the foreign or temporary parts are excluded from Git.
