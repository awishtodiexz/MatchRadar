# Agent notes

## Verification

- Fast verification: `npm run verify:fast`
- Browser verification: `npm run verify:ui`
- Isolated native run: `npm run dev:isolated`
- README and brand imagery: `npm run screenshots`

## Windows sandbox build trap

This workspace can carry a low-integrity label. If Vite or esbuild fails while removing `%TEMP%\esbuild-*` with `Access is denied`, rerun the command with `TEMP` and `TMP` pointed inside the workspace, for example `verification/artifacts/tmp-build`. The failure is environmental, not a source error.

If `tauri dev` panics with `Failed to setup app: Access is denied` before any application setup output, the failure is in Tauri's window/WebView2 creation path rather than MatchRadar setup code. In this shell it is environmental or a collision with the existing instance/shared application data. Use `npm run dev:isolated`; its Tauri override keeps the audit identifier, WebView2 profile, and state inside `verification/artifacts/native-appdata`, so it also cannot touch real user data.

## Worktree safety

The worktree is shared and may contain unrelated agent or user changes. Never reset, clean, stash, restore or commit files wholesale.

## CSS ownership and cleanup trap

`src/app.css` declares the cascade order as `base` then `scoreboard`. `src/base.css` owns reset and structural layout; `src/scoreboard.css` owns tokens, theme and visual treatment. Keep that boundary instead of flattening the files mechanically.

Match-row separators stay painted by `.match-row::after`, not `border-bottom`: a real border shrinks the row content box only on rows that show it and moves the centred team lines by half a pixel. Do not move the rule back into layout without re-checking the All/Upcoming raster test.

Do not remove a declaration from a comma-separated CSS rule merely because one selector is overridden later. The removal affects every selector in that rule. Either prove every selector is overridden in the same at-rule context or leave the declaration in place; verify group headings still use `justify-content: space-between` visually.
