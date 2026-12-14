# Releasing MatchRadar

Publishing is manual. Windows validation builds installers for main, release branches, version tags, and manual runs. It never publishes a release.

## Prerequisites

- Node.js 22, stable Rust (MSVC) and Visual Studio Build Tools with the "Desktop development with C++" workload, as for `scripts/build-local.ps1`.
- Git for Windows, a clone of the repository, and the GitHub CLI (`gh`) signed in with permission to create releases. An extracted ZIP can build locally but cannot establish which commit produced an installer.
- Matching versions in the package, Cargo, and Tauri manifests and lockfiles. Commit the version bump and a dated changelog entry on the candidate branch.

## Test the installer before publishing

1. Push the reviewed commit to a `release/` branch. Wait for **Windows validation** to pass, including both installer jobs.
2. Check the `fresh` and `upgrade` logs. Both jobs check the same installer hash on separate disposable Windows runners. Windows UI Automation opens Settings and quits the installed app before uninstall. The fresh job also checks tray hiding and single-instance restore. The upgrade job starts a test-only 0.9.0 build of the same source with a test profile, verifies that the new build keeps the saved club and preferences, then checks that the older installer refuses a downgrade. This tests installer behavior, not migration from an earlier public release. Never distribute the test fixture.
3. Download `matchradar-windows-installer` from that run. Compare its SHA-256 with both job logs. Never assume a second build has the same hash. Hosted runners do not establish notification banner behavior on a Windows desktop.
4. Fast-forward `main` to the tested commit and verify Windows validation on `main`. If the commit changes, repeat the release checks.
5. To publish the tested CI binary, create the release at that exact commit. Attach the downloaded installer and `SHA256SUMS.txt`. Include the version's changelog entry, requirements, signing status, SHA-256, and upgrade instructions.
6. Download both files from the public release. Check the installer against the original SHA-256, confirm the tag resolves to the tested commit, and check the tag workflow.
7. Inspect the tag's source ZIP as well as the installer. It contains the files at the tag, not later changes to `main`. Once verification passes, retire the temporary branch only if it has no open pull requests or changes outside `main`. Keep the published tag.

## Publish a local Windows build instead

Test the exact local installer on disposable Windows systems before publishing it. The local script only accepts its own verified build. Do not copy a CI installer into the local build directory or edit the verification stamp.

1. On a clean, up-to-date `main`, build and check: `powershell -ExecutionPolicy Bypass -File scripts/build-local.ps1`. Without `-SkipTests` on a clean tree it writes `src-tauri/target/release/bundle/nsis/verified-commit` with the commit and installer SHA-256.
2. Dry run: `powershell -ExecutionPolicy Bypass -File scripts/release-local.ps1 -SkipBuild`. It publishes nothing, prints the trust checks below and exits 1 if any fails.
3. Review the output. Every check must be `PASS`, and the `Signature` line must say what you expect.
4. Publish: rerun with `-SkipBuild -Publish`. It repeats all checks, confirms `origin/main` equals HEAD and that the tag does not exist on `origin`, re-hashes the staged copy and creates the release and tag `v<version>` with the installer and `SHA256SUMS.txt`.
5. Download the asset from the release page and confirm its SHA-256 matches the notes.

## Trust checks

| Check                     | Passes when                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| Installer version         | The Windows product version matches `package.json`.                                            |
| Release notes             | The changelog has a nonempty, dated entry for the release version.                             |
| Checksum                  | The installer's SHA-256 and HEAD match the `verified-commit` stamp from a tested build.        |
| Clean tree                | `git status --porcelain` is empty.                                                             |
| Branch                    | The current branch is `main`.                                                                  |
| Tag matches version       | The tag is `v` plus the `package.json` version.                                                |
| Tag is new                | The tag does not exist yet; it is created at HEAD. Existing tags are never replaced.           |
| Installer newer than HEAD | The installer was written after the HEAD commit time.                                          |
| Authenticode              | `Get-AuthenticodeSignature` reports `Valid` or `NotSigned`. Any other state blocks publishing. |

## Package privacy

The Windows package script remaps paths for the source checkout, Cargo dependencies, and the user directory. It checks the built executable for Windows user-directory paths before the local build can mark the installer ready to publish.

## Signing status

MatchRadar installers are currently unsigned. The script reads the installer's real Authenticode state and never claims a signature it does not have:

- `NotSigned`: the output says `NOT SIGNED` and the release notes state that the installer is unsigned and that SmartScreen may warn.
- `Valid`: the output and notes name the signing certificate's subject.
- Anything else (for example `HashMismatch`): the signature is present but broken, and publishing is refused.

To run the checks against another file, such as a stand-in, pass `-InstallerPath <file>`. This works only without `-Publish`.
