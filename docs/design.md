---
name: MatchRadar
description: Compact live football-results companion
colors: {ground: "#111317", surface: "#161920", raised: "#1c2029", text: "#f3f4f6", muted: "#9ca3af", live: "#22c55e", liveLight: "#137336", away: "#8b93a1", awayLight: "#6b7280", zoneUcl: "#60a5fa", warning: "#f59e0b", danger: "#f87171", paper: "#ffffff", paperSubtle: "#f4f5f7", ink: "#111827"}
typography: {scoreboard: {fontFamily: "Bahnschrift", fontSize: "22px", fontWeight: 700}, body: {fontFamily: "Segoe UI Variable Text", fontSize: "12px"}, label: {fontFamily: "Segoe UI Variable Text", fontSize: "12px", fontWeight: 600}}
rounded: {control: "8px", panel: "10px", shell: "12px", pill: "999px"}
spacing: {unit: "4px", gutter: "14px"}
components: {icon-button: {textColor: "{colors.muted}", rounded: "6px", size: "30px"}, tab-active: {textColor: "{colors.text}", typography: "{typography.label}"}}
---

# MatchRadar design system

<!-- impeccable:design-map -->
Colors: dark ground #111317, surface #161920, live #22c55e; light paper #ffffff, subtle #f4f5f7, ink #111827; live green #22c55e/#137336 marks live state only, every other selection is ink
Fonts: Segoe UI Variable Text (UI, tabs, labels, body); Bahnschrift (scoreboard numerals)
Spacing/radius: 4px unit, 14px gutter; 8px control, 10px panel, 12px shell, 999px pills
Full: .impeccable/design-full.md (read a section when you need its detail)

## CSS ownership

`src/app.css` declares the cascade order as `base` then `scoreboard` and is the only stylesheet imported by `src/main.tsx`. `src/base.css` owns the browser reset, shell layout, structural geometry and behavior shared across surfaces. `src/scoreboard.css` owns design tokens, theme color, typography, visual states and the ruled-scoreboard treatment. Same-selector overrides are intentional only when the scoreboard layer refines a structural base rule; new visual rules belong in `src/scoreboard.css`, while reusable layout primitives belong in `src/base.css`.
