# Contributing to MatchRadar

## Report a problem

Check the [latest Windows release](https://github.com/awishtodiexz/MatchRadar/releases/latest) and [existing issues](https://github.com/awishtodiexz/MatchRadar/issues) first. If the problem is new, [open a report](https://github.com/awishtodiexz/MatchRadar/issues/new/choose).

For a score or alert problem, include the competition, teams, approximate time and time zone. Say whether the widget showed a live, saved or pending score. For a layout problem, include the window size, Windows scaling and MatchRadar text size.

Issues are public. Crop screenshots to the widget and remove personal details from diagnostics. Do not attach your app data folder. Use the [security policy](SECURITY.md) for private reports.

## Make a change

1. Start a branch from `main`. For a new feature, describe the matchday problem in an issue before committing to a design.
2. Follow the [Windows setup guide](../docs/development.md). Use `npm run dev:isolated` to test without changing your installed preferences.
3. Keep the change focused. For a bug, describe how to reproduce it and add a regression test when practical. Use a small fixture instead of relying on a match being live.
4. Run `npm run verify:fast` for frontend changes. For visible changes, also run `npm run verify:ui` and check the [default widget](../docs/design.md) before testing other sizes. For Rust changes, run the formatting, Clippy and test commands in the setup guide.
5. In the pull request, explain what changed for the user, what you checked and anything you could not verify. Include before and after images for layout changes. Documentation-only changes need a link and formatting check, not a Windows build.

Before pushing, check `git diff --cached` and `git var GIT_AUTHOR_IDENT` locally. If you prefer to keep your email private, configure your [GitHub no-reply address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) before committing.

Please follow the [code of conduct](CODE_OF_CONDUCT.md).
