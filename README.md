<div align="center">

<img src="brand/icon.svg" width="96" height="96" alt="POCKET icon" />

# POCKET

**Private, offline personal finance for Windows and Android.**<br />
Your budget sheet as an app: plan the month, track every taka, and reconcile your real balances in one tap.

[![Latest release](https://img.shields.io/github/v/release/fr4gout/Pocket?style=flat-square&label=release&color=111111)](https://github.com/fr4gout/Pocket/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/fr4gout/Pocket/build.yml?branch=main&style=flat-square&label=build)](https://github.com/fr4gout/Pocket/actions/workflows/build.yml)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Android-111111?style=flat-square)
![Offline](https://img.shields.io/badge/data-offline%20%26%20encrypted-111111?style=flat-square)
[![Built with Claude Code](https://img.shields.io/badge/built%20with-Claude%20Code-D97757?style=flat-square&logo=claude&logoColor=white)](https://claude.com/claude-code)

[**Download**](#download) · [Features](#features) · [Privacy](#privacy--security) · [Build from source](#development) · [Changelog](CHANGELOG.md)

</div>

---

## Why POCKET

Most finance apps want an account, a subscription and your bank login. POCKET wants none of them. Everything stays **on your device, encrypted**, and the app works with no internet connection.

It was built for how money actually moves in Bangladesh: **cash, bank and bKash / Nagad / Rocket**, amounts in **৳ with lakh/crore grouping**, and cash-out charges that eat into mobile balances.

## Download

| Platform | File | Notes |
|---|---|---|
| **Windows 10/11** | `POCKET_x.y.z_windows_x64-setup.exe` | Recommended. Updates itself from inside the app. |
| Windows (managed installs) | `POCKET_x.y.z_windows_x64.msi` | |
| **Android 8.0+** | `POCKET_x.y.z_android.apk` | Allow *Install unknown apps* for your browser or file manager. New versions install over the old one and keep your data. |

**→ [Get the latest release](https://github.com/fr4gout/Pocket/releases/latest)**. Every release lists what changed, and `SHA256SUMS.txt` lets you verify the downloads.

## Features

### Plan and track
- **Monthly plan:** your budget sheet as a live screen with Income, Bills (with due days), Savings, Expenses, Debt and **Left to spend**, each shown as *budget vs actual*. Edit budgets in place, or tap an Actual to see and edit the transactions behind it. The month can start on salary day.
- **Transactions:** income, spending, transfers and refunds, with search, filters, receipts (photo or PDF) and undo.
- **Accounts:** grouped as Cash · Bank · Mobile banking · Savings · Credit cards, with group totals, a 90-day trend and card limit / owed / available.
- **Budgets, bills and goals:** monthly limits with pace warnings; bills and subscriptions from weekly to yearly with optional auto-record; loans with repayment progress; savings goals with the amount needed per month.
- **Reports:** month, 3 months or year; income vs spending, categories and merchants; PDF export.

### Balance check: reconcile like your sheet
1. Type what your wallet, bank and bKash/Nagad/Rocket **really** hold.
2. POCKET shows **one total gap**: money spent but not recorded, or more than recorded.
3. Retrace your steps and add what you remember. **The gap shrinks as you go.**
4. Put whatever is left in **Extra** in one tap (or take extra money off Extra, or record it as income).

Money that's only on the wrong account becomes a **transfer**, not fake spending plus fake income. The card also shows what mobile balances are **worth in cash after the agent cash-out charge**.

### Everyday comfort
- **Transfer fees** (e.g. bKash cash-out) suggested and recorded as spending.
- **CSV import/export** (validated, duplicate detection, DD/MM/YYYY, formula-injection safe).
- **Encrypted backups** (`.pocket`, AES-256-GCM) that move between Windows and Android.
- **Desktop:** sidebar (compact or expanded), command palette **Ctrl K**, shortcuts (**N** new, **Ctrl 1–9** pages, **Ctrl L** lock, **Ctrl ⇧ H** hide amounts), context menus, F11 full screen.
- **Android:** bottom tab bar, drag-to-dismiss sheets, hardware Back, fingerprint unlock.
- **In-app updates** with release notes shown before you install.

## Privacy & security

| | |
|---|---|
| **Storage** | SQLite encrypted with **SQLCipher** (AES-256) through Rust. Every save is one SQL transaction: it completes fully or not at all. |
| **PIN** | A random 256-bit database key, wrapped with **Argon2id** (64 MiB) + AES-256-GCM. Without the PIN the database can't be opened. |
| **No PIN** | The key is kept in Windows Credential Manager, or in the app's private storage on Android. |
| **Network** | Only to check GitHub Releases for updates. No account, no server, no analytics. |
| **Extras** | Auto-lock, hide amounts, erase everything. |

## Accounting rules

These rules are enforced by the engine and covered by tests in [`tests/engine.test.ts`](tests/engine.test.ts):

- Money is stored as **integer paisa**. Amounts never use floating point.
- **Transfers** move money between your own accounts and are never income or spending.
- **Credit cards:** a purchase is spending and increases what you owe. Paying the card is a transfer, so nothing is counted twice.
- **Refunds** reduce the category they belong to and are never counted as income.
- **Balance check:** wrong-account money is settled with a transfer. The rest becomes Extra spending, a refund into Extra, or income, so balances always match reality.
- **Monthly plan:** bill payments belong to Bills, loan payments to Debt, everything else to Expenses. No amount appears in two places.

## Tech stack

| Layer | Technology |
|---|---|
| App shell | [Tauri 2](https://v2.tauri.app/): one codebase for Windows and Android |
| Interface | React 19 + TypeScript, hand-built design system (no UI framework) |
| Finance engine | Pure TypeScript, unit-tested with Vitest |
| Storage & crypto | Rust · rusqlite + SQLCipher · Argon2id · AES-GCM |
| CI / releases | GitHub Actions: tests, Windows installers, signed APK, emulator and desktop smoke tests |

```
src/engine/     Finance engine (pure TypeScript, no UI): every calculation
src/data/       Storage contract, Tauri bridge, browser fallback, schemas, crypto
src/ui/         Design system: primitives, sheets, menus, toasts, charts, icons
src/screens/    Every screen
src/styles/     Tokens (dark/light), materials, components, motion
src-tauri/      Rust: SQLCipher database, migrations, key management, commands
tests/          Engine unit tests · end-to-end flows (Playwright)
```

**Performance:** animations use only transform and opacity, so the GPU runs them. Heavy work (PIN key derivation, database writes) runs off the UI thread. Low-power Android phones get solid surfaces instead of glass automatically.

## Development

Requirements: Node 20+, Rust (stable) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). SQLCipher is built with OpenSSL from source, which needs **Perl**; on Windows install [Strawberry Perl](https://strawberryperl.com/).

```bash
npm install
npm test                     # finance engine tests
npm run dev                  # browser preview (encrypted IndexedDB fallback)
npm run app:dev              # desktop app in development
npm run app:build            # → src-tauri/target/release/bundle/{msi,nsis}/
cd src-tauri && cargo test   # database, foreign keys, key wrapping
```

Android needs Android Studio with the SDK and NDK (`ANDROID_HOME` and `NDK_HOME` set):

```bash
npm run android:init         # once: generates src-tauri/gen/android
npm run icons                # all icon sizes from brand/icon.svg
npm run android:build        # → APK + AAB
```

## Releasing

`package.json` is the only place the version lives.

1. Add a `## [x.y.z] - date` section to [`CHANGELOG.md`](CHANGELOG.md). It becomes the release page text and the *What's new* in **Settings → App updates**. The release stops if it's missing.
2. Run:
   ```bash
   npm run release          # patch: 1.2.0 → 1.2.1
   npm run release:minor    # minor: 1.2.x → 1.3.0
   ```

GitHub Actions then runs every check below and publishes the release with the installers, the APK, `SHA256SUMS.txt` and `latest.json` for in-app updates.

<details>
<summary><b>Signing secrets</b></summary>

- **Windows updates:** `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/pocket-updater.key`; keep it private and backed up, because without it existing installs can't verify new updates). `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is optional.
- **Android:** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`. Every APK must be signed with the same key so updates install over the old app.

</details>

## Quality checks

Every push runs these, and releases are only published when all of them pass:

- **Engine:** TypeScript typecheck and unit tests (money, dates, transfers, credit cards, refunds, budgets, bills, CSV, monthly plan, balance check).
- **Windows:** Rust tests (database round-trip, foreign keys, CHECK constraints, wrong-key rejection, PIN wrap/unwrap), then the `.exe` and `.msi` builds.
- **Desktop smoke test:** the real app runs under a virtual display, self-tests encrypted storage (every record type, atomic batches, PIN lock/unlock/change/remove), then screenshots every screen and fails if any is blank.
- **Android:** the signed APK runs on an emulator. CI taps through onboarding and the main screens and fails on blank screens or crashes.

## Credits

<table>
<tr>
<td width="120" align="center">
<img src="public/maker.jpg" width="96" height="96" alt="Naimur Nabil" />
</td>
<td>

### Naimur Nabil · [@fr4gout](https://github.com/fr4gout)
**Founder · UI/UX Designer · Developer**

POCKET began as a monthly budget sheet and grew into the app it is today.

[GitHub](https://github.com/fr4gout) · [Facebook](https://www.facebook.com/naimur.nabil2001) · [Instagram](https://www.instagram.com/nabi.whyy_/) · [Discord community](https://discord.gg/e2sGQXYZTy)

</td>
</tr>
<tr>
<td width="120" align="center">
<img src="https://img.shields.io/badge/Claude_Code-D97757?style=for-the-badge&logo=claude&logoColor=white" alt="Claude Code" />
</td>
<td>

### Built with [Claude Code](https://claude.com/claude-code)
The finance engine, encrypted storage, screens and tests were written together with Claude Code, Anthropic's AI coding agent.

</td>
</tr>
</table>

<div align="center"><sub>Your money, on your device. Nothing is uploaded.</sub></div>
