# Developing MatchRadar

You will need Node.js 22 or later, stable Rust with the MSVC toolchain, the Visual Studio C++ build tools, WebView2, and Microsoft Edge for the Playwright checks. See the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for details.

For development, [clone the repository](https://github.com/awishtodiexz/MatchRadar) with Git for Windows. To try a local build without Git, [download the main branch ZIP](https://github.com/awishtodiexz/MatchRadar/archive/refs/heads/main.zip) and extract it first. Run commands from the folder containing `package.json`.

## Run locally

```powershell
npm ci
npm run tauri dev        # native app
npm run dev:isolated     # native app with a separate profile
npm run dev              # frontend shell; native data is desktop-only
```

Use `npm run dev:isolated` when testing startup, saved settings or recovery. It uses a separate application identifier and WebView2 profile, with its own state under `verification/artifacts/native-appdata`. If the normal development window fails to open, check for another running instance before changing any saved data.

## Checks

```powershell
npm run verify:fast      # version check, CSS layer check, format check, lint, frontend tests and production build
npm run verify:ui        # Playwright journeys and accessibility checks
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Rust tests need the Visual Studio C++ environment. Run them from Developer PowerShell, or use the installer build below.

For score changes and alerts, read [how live events drive highlights and notifications](../verification/live-event-contract.md). Both implementations run against the same match sequences. The browser replay saves screenshots and layout measurements to `verification/artifacts/matchday-replay/`.

## Build a Windows installer

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-local.ps1
```

The script loads the Visual Studio environment, installs the locked dependencies, runs the checks and builds the x64 installer in `src-tauri/target/release/bundle/nsis/`. It prints the installer path and SHA-256. A source ZIP can build an installer for local use, but has no Git commit to verify for publication.

If Vite or MSVC reports an access error under `%TEMP%`, point the temporary directory inside the ignored build folder. The local build script does this automatically.

```powershell
$env:TMP = Join-Path (Get-Location) 'src-tauri\target\.build-temp'
$env:TEMP = $env:TMP
New-Item -ItemType Directory -Force -Path $env:TMP | Out-Null
```

## Working on the interface

Start with the [design guide](design.md) and the [default widget](screenshots/widget-dark.png). The [product guide](product.md) explains the difference between a live update and a saved score.

The [CSS entry point](../src/app.css) loads the `base` layer before `scoreboard`. Keep resets and structural layout in [base.css](../src/base.css). Change shared colours, typography and visual states in [scoreboard.css](../src/scoreboard.css).

Keep the match separator on `.match-row::after`. A border changes the row's content height and can shift team names by half a pixel between All and Upcoming. When editing a grouped selector, check each matching view, including date and competition headings.

## Automatic local rebuilds

```powershell
git config core.hooksPath .githooks   # once per clone
```

These optional hooks run after commits, merges and history rewrites. A background build closes the running **local build**, rebuilds the app and installer without the test suites, then reopens the local app. It skips unchanged inputs after the first successful build. See `src-tauri/target/auto-build/auto-build.log` for progress.

Background builds skip CI and automated sessions that set `T3_ACP_MCP_CALL`. Set `$env:MATCHRADAR_SKIP_AUTOBUILD = '1'` to skip them in your PowerShell session. If you enabled the hooks with the command above, run `git config --unset core.hooksPath` to disable them.

## Repository layout

- `src/` contains the React UI.
- `src-tauri/` handles the Windows shell, networking, saved state, and notifications.
- `verification/` and `tests/` contain UI checks and fixtures. Run `npm run screenshots` to refresh README images from fixture data.
- `scripts/` contains the build and release helpers. See the [release guide](releasing.md) for installer and publishing checks.
