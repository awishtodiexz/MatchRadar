<div align="center">
  <img src="docs/brand/banner.png" alt="MatchRadar — live Premier League and Champions League scores on your Windows desktop" width="100%">
</div>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white" alt="Tauri 2">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=06202a" alt="React 19">
  <img src="https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
</p>

<p align="center">
  <a href="https://github.com/awishtodiexz/MatchRadar/releases/latest"><strong>Download for Windows 10/11 →</strong></a>
</p>

<p align="center">
  <sub><a href="#screenshots">Screenshots</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#development">Build from source</a></sub>
</p>

MatchRadar keeps scores, fixtures and the clubs you follow in a small window that stays with you while you work. Open any match for a Match Centre built around one scoreboard: a compact incident timeline, match statistics, lineups and full commentary. Preferences and cached data stay on your device, and there is no account to create.

## Screenshots

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/widget-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/widget-light.png">
    <img src="docs/screenshots/widget-dark.png" width="390" alt="MatchRadar widget showing live Premier League scores, upcoming fixtures and recent results">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-centre-overview.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/match-centre-overview-light.png">
    <img src="docs/screenshots/match-centre-overview.png" width="390" alt="Match Centre overview showing the Arsenal versus Leeds United timeline">
  </picture>
</p>

<p align="center">
  <sub><strong>Widget</strong> · scores at a glance &nbsp;·&nbsp; <strong>Match Centre</strong> · the full story</sub><br>
  <sub>Screenshots use sample match data.</sub>
</p>

## Features

- **Live at a glance.** Follow the Premier League, Champions League, or both. Scores, kick-off times, league standings and independent refresh status stay in view.
- **A proper Match Centre.** Goals, cards and substitutions by half, provider stats with comparison bars, formation lineups, and filtered commentary in the same compact window.
- **Clubs, not accounts.** Choose followed clubs in first-run onboarding or search later. Get reminders, match-start alerts and optional goal and full-time alerts, with per-match mute when you need quiet.
- **Tray-first by design.** The close control hides to the tray. Toggle with `Ctrl+Shift+M`, pin above other windows, start hidden at sign-in, use Celsius or Fahrenheit, choose 12/24-hour or system time, and recover automatically if a monitor disappears.
- **Keyboard friendly.** `1`–`5` switch views, `R` refreshes, `/` focuses the match search, `[` and `]` step through matches, and right-click a match to follow a club or copy the score.
- **Private by design.** No account, API key, analytics or telemetry. Preferences and cached data stay on your device; live scores and match details are fetched from ESPN.

<details>
<summary>More screenshots</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-centre-stats.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/match-centre-stats-light.png">
    <img src="docs/screenshots/match-centre-stats.png" width="390" alt="Match Centre statistics comparing Arsenal and Leeds United">
  </picture>
</p>

</details>

## Install

**Windows 10/11 (64-bit)** with the [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

1. [Download the latest installer](https://github.com/awishtodiexz/MatchRadar/releases/latest).
2. Quit any running MatchRadar instance from the tray.
3. Run the installer and launch MatchRadar.

The installer is unsigned, so Windows may show a SmartScreen warning. If it does, choose **More info → Run anyway**. The release notes include the installer's SHA-256 checksum. There is no auto-updater yet; future versions install over the current one.

The installer corresponds to its release tag; `main` may contain changes not yet included in a release.

MatchRadar lives in the tray: the close control hides it, and you can click the tray icon or press `Ctrl+Shift+M` to bring it back. Choose **Quit** in the tray menu to exit fully.

## Development

You will need Node.js 22, stable Rust with the MSVC toolchain, the Visual Studio C++ build tools, WebView2, and Microsoft Edge for the Playwright checks. See the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for details.

### Run locally

```powershell
npm ci
npm run tauri dev        # native app
npm run dev:isolated     # native app with isolated audit identity and data
npm run dev              # frontend shell; native data is desktop-only
```

### Checks

```powershell
npm run format           # format the frontend code with Prettier
npm run verify:fast      # version check, format check, lint, frontend tests and production build
npm run verify:ui        # Playwright journeys and accessibility checks
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Rust tests need the Visual Studio C++ environment. Run them from a Developer PowerShell, or use `.\scripts\build-local.ps1`, which loads it and builds the NSIS installer.

Security software can lock files in your temporary directory, which breaks builds with confusing errors: `npm run build` fails with `[vite:esbuild-transpile] remove ...esbuild-...: Access is denied`, and `cargo test` with `cl : Command line error D8050`. `.\scripts\build-local.ps1` avoids both by redirecting `%TEMP%` into the ignored `src-tauri\target\.build-temp` directory. To run the checks individually, do the same redirect in your shell first:

```powershell
$env:TMP = Join-Path (Get-Location) 'src-tauri\target\.build-temp'
$env:TEMP = $env:TMP
New-Item -ItemType Directory -Force -Path $env:TMP | Out-Null
```

### Automatic local rebuilds

```powershell
git config core.hooksPath .githooks   # once per clone
```

After every commit, merge or pull that changes app sources, `scripts/auto-build.ps1` rebuilds the app and installer in the background, closes the running local build and reopens the new one. Doc-only changes are skipped. Progress is logged to `src-tauri/target/auto-build/auto-build.log`.

Tauri and Rust own the native window, networking, persistence, notifications and background refresh; React renders the interface. `npm run screenshots` rebuilds the banner and screenshots above.

The frontend lives in `src/`, the desktop backend in `src-tauri/`, and browser checks and fixtures in `verification/` and `tests/`. Release and local build helpers are in `scripts/`.

## Contributing

Found a bug or have an idea? [Open an issue](https://github.com/awishtodiexz/MatchRadar/issues). Code changes are welcome — run the checks under Development, including the Rust ones, before opening a pull request.

For security reports, follow [SECURITY.md](.github/SECURITY.md) instead of opening a public issue.

## Data

Fixtures, scores and match details come from ESPN's **unofficial, undocumented** public JSON endpoints. Availability, accuracy and usage rights are not guaranteed.

Requests for match data and images connect to ESPN services, which can see your IP address and normal request metadata. Preferences, cached match data and diagnostic logs are stored locally.

MatchRadar is not affiliated with ESPN, the Premier League or UEFA. Club crests and competition badges load from ESPN's CDN, with initials as an offline fallback.

## License

MatchRadar is released under the [MIT License](LICENSE). Match data, club crests and competition badges belong to their respective owners and are not covered by this license.

---

<p align="center">
  <sub><a href="https://github.com/awishtodiexz/MatchRadar/releases">Releases</a> · <a href="https://github.com/awishtodiexz/MatchRadar/issues">Issues</a> · <a href=".github/SECURITY.md">Security</a> · <a href="LICENSE">License</a></sub>
</p>
