# Developing MatchRadar

You will need Node.js 22 or later, stable Rust with the MSVC toolchain, the Visual Studio C++ build tools, WebView2, and Microsoft Edge for the Playwright checks. See the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for details.

## Run locally

```powershell
npm ci
npm run tauri dev        # native app
npm run dev:isolated     # native app with isolated audit identity and data
npm run dev              # frontend shell; native data is desktop-only
```

## Checks

```powershell
npm run verify:fast      # version check, CSS layer check, format check, lint, frontend tests and production build
npm run verify:ui        # Playwright journeys and accessibility checks
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Rust tests need the Visual Studio C++ environment. Run them from a Developer PowerShell, or use `.\scripts\build-local.ps1`, which loads it and builds the NSIS installer.

If Vite or MSVC reports an access error under `%TEMP%`, point the temporary directory inside the ignored build folder. The local build script does this automatically.

```powershell
$env:TMP = Join-Path (Get-Location) 'src-tauri\target\.build-temp'
$env:TEMP = $env:TMP
New-Item -ItemType Directory -Force -Path $env:TMP | Out-Null
```

## Automatic local rebuilds

```powershell
git config core.hooksPath .githooks   # once per clone
```

After a commit, merge, or pull that changes app sources, `scripts/auto-build.ps1` rebuilds the app and installer in the background, closes the running local build and reopens the new one. Doc-only changes are skipped. Progress is logged to `src-tauri/target/auto-build/auto-build.log`.

## Repository layout

- `src/` contains the React UI.
- `src-tauri/` handles the Windows shell, networking, saved state, and notifications.
- `verification/` and `tests/` contain UI checks and fixtures. Run `npm run screenshots` to refresh README images from fixture data.
- `scripts/` contains the build and release helpers. See the [release guide](releasing.md) for installer and publishing checks.
