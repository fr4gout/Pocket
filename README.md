# POCKET

Private, offline personal finance for **Windows** and **Android**. Dark-first design with frosted glass, and colour used only where it means something. Data is stored encrypted on the device: SQLite with SQLCipher.

Supports **BDT (৳)** with lakh/crore grouping, plus cash, bank, **bKash**, **Nagad**, **Rocket**, savings and credit-card accounts.

![icon](brand/icon.svg)

## Features

| Area | What it does |
|---|---|
| **Monthly plan** | Your budget sheet as a live screen: Overview, Cashflow, Income, Bills (due day), Savings, Expenses, Debt, each **budget vs actual**, plus **Left to spend**. Budgets are editable in place. Tap an Actual to see, add, edit or delete the transactions behind it (account balances follow); remove a line together with its transactions, with undo. The month can start on salary day. |
| Overview | Net worth, income / spending / net cash flow, spending vs last period, category breakdown, **where your money is** (Cash · Bank · Mobile banking · Savings · Cards), recent activity, budgets, upcoming bills |
| Transactions | Income, expense, transfer, refund · search & filters · receipts (photo/PDF) · context menu · undo |
| Accounts | Grouped as Cash, Bank, Mobile banking (bKash/Nagad/Rocket), Savings, Credit cards with group totals · 90-day trend · card limit / owed / available · last-checked date |
| **Balance check** | Type what your wallet, bank and bKash/Nagad/Rocket really hold. Missing money is recorded as *Untracked* spending (forgotten expenses never disappear), extra money as *Untracked income*, or fix a wrong start balance. Weekly reminder. |
| Transfers | Optional fee (e.g. bKash cash-out, suggested automatically) recorded as spending in *Fees & charges* |
| First run | Add every account at once — Cash, bKash, Nagad, Rocket, each bank, savings, cards — with today's balances |
| Budgets | Monthly limits per category, pace warning, spending outside budgets |
| Bills & debts | Bills & subscriptions (weekly → yearly, month-end safe, optional auto-record), loans with repayment progress |
| Savings goals | Target, monthly plan, deadline → needed per month, contributions & withdrawals |
| Reports | Month / 3 months / year, income vs spending, categories, merchants, PDF export with a branded cover |
| Import / export | CSV in (validated, duplicate detection, DD/MM/YYYY) and out (formula-injection safe) |
| Backup / restore | AES-256-GCM encrypted `.pocket` files that move between Windows and Android, validated before restore |
| Security | PIN lock (Argon2id-wrapped key), auto-lock, fingerprint on Android, hide amounts, erase all |

Desktop has a sidebar, command palette (**Ctrl K**), shortcuts (**N** new, **Ctrl 1–9** pages, **Ctrl L** lock, **Ctrl ⇧ H** hide amounts) and context menus. Android has a bottom tab bar (Home · Activity · Add · Insights · More), bottom sheets with drag-to-dismiss, and hardware Back closes overlays.

## Accounting rules (tested in `tests/engine.test.ts`)

- Money is stored in **integer paisa**. Floats are never used for amounts.
- **Transfers** move money between your own accounts and never count as income or spending.
- **Credit cards**: a purchase is spending and makes the card balance negative (you owe). Paying the card from a bank or wallet is a transfer, so it isn't counted twice.
- **Balance check**: the difference between the real and recorded balance becomes a normal income/expense (or an opening-balance correction), so balances always match reality and totals stay honest.
- **Transfer fees** are spending from the source account; the transfer itself stays neutral.
- **Refunds** link to the original purchase, reduce that category's spending, are never income, and can't exceed what's left to refund.
- **Monthly plan**: bill payments belong to Bills, loan payments belong to Debt, everything else belongs to Expenses, so no amount appears in two places.

## Architecture

```
src/engine/     Shared finance engine (pure TypeScript, no UI) — all calculations
src/data/       Storage contract (repo.ts), Tauri bridge, browser fallback, Zod schemas, crypto
src/ui/         Design system: primitives, overlays (sheet/menu/toast/palette), SVG charts, icons, brand
src/styles/     tokens.css (dark/light), materials.css (4 glass levels + fallbacks), components, app
src/screens/    All screens
src-tauri/      Rust: SQLCipher database, migrations, foreign keys, key management, commands
brand/          App icon source (SVG)
tests/          Engine unit tests (Vitest/Node) · e2e flows (Playwright)
```

**Storage**: on Windows and Android the app uses Rust + SQLCipher (`src-tauri/src/db.rs`). The tables have typed columns, CHECK constraints and deferred foreign keys. Every save is a single SQL transaction, so it either completes fully or not at all. When run in a normal browser (`npm run dev`), a fallback stores an AES-GCM-encrypted snapshot in IndexedDB.

**Keys**: a random 256-bit database key. With a PIN, that key is wrapped using Argon2id (64 MiB) and AES-256-GCM, so the PIN is required to open the database. Without a PIN, Windows keeps the key in Credential Manager and Android keeps it in the app's private storage.

**Materials**: four levels (solid → subtle → glass → elevated). Blur is used only on overlays and navigation, never on data. Low-end Android phones, reduced-transparency settings and webviews without blur support fall back to solid surfaces.

## Download

Get the latest **Windows installer (.exe / .msi)** and **Android APK** from [Releases](https://github.com/fr4gout/Pocket/releases/latest).

## Releasing a new version

GitHub Actions (`.github/workflows/build.yml`) builds everything in the cloud, so no local Android Studio is needed. `package.json` is the only place the version lives (`tauri.conf.json` reads it).

```bash
npm run release          # 1.1.1 → 1.1.2: bump, commit "Release v1.1.2", push to main
npm run release:minor    # 1.1.x → 1.2.0
```

The workflow runs the tests, builds the Windows `.exe`/`.msi` and a signed APK, then publishes release `v1.1.2` with a `latest.json` for in-app updates.

**In-app updates.** Settings → *App updates* (and a quiet check after unlock):
- **Windows** downloads the signed installer, updates in place and restarts. Needs repository secret `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/pocket-updater.key`; keep that file private and backed up: losing it means existing installs can't verify new updates). `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is optional (the key has no password).
- **Android** opens the new APK; installing it over the old app keeps your data. This only works if every APK is signed with the same key: secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS`.

## Build locally

Requirements: Node 20+, Rust (stable), and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).
SQLCipher is built with OpenSSL from source, which needs **Perl**: on Windows install [Strawberry Perl](https://strawberryperl.com/).

```bash
npm install
npm test                 # finance engine tests
npm run dev              # browser preview at http://localhost:1420
npm run app:dev          # Windows desktop app (dev)
npm run app:build        # → src-tauri/target/release/bundle/{msi,nsis}/
cd src-tauri && cargo test   # database, foreign keys, key wrapping
```

Android (needs Android Studio, SDK and NDK, with `ANDROID_HOME` and `NDK_HOME` set):

```bash
npm run android:init     # once — generates src-tauri/gen/android
npm run icons            # generates all icon sizes from brand/icon.svg
npm run android:build    # → APK + AAB (sign before publishing)
```

## Verification status

**Checked while building this:**
- 13 engine tests pass: money parsing and formatting, dates, transfers, credit cards, refunds, budgets, recurring bills, CSV, monthly plan.
- In a real browser, I took screenshots of every screen in dark and light at desktop (1440×900) and Android (390×844) sizes, with no console errors.
- These end-to-end flows pass in the browser:
  - onboarding with a PIN;
  - adding an expense;
  - the over-refund block, then a valid refund;
  - inline plan edits;
  - the command palette;
  - lock, wrong PIN, unlock;
  - data surviving a reload;
  - an encrypted backup (confirmed to contain no plain text), restore, and wrong-passphrase rejection;
  - CSV export.

**Checked on every build (GitHub Actions):**
- **Windows:** Rust tests (database round-trip, foreign keys, CHECK constraints, wrong-key rejection, PIN wrap/unwrap), then the `.exe` and `.msi` installers.
- **Desktop smoke test:** the real built app runs under a virtual display. It self-tests the encrypted storage (round-trip of every record type, an atomic batch with no partial writes, PIN lock, unlock, change and remove), then screenshots all 15 screens and fails the build if any screen is blank.
- **Android:** the signed APK is installed on an emulator. CI taps through onboarding, Home, Activity, Monthly plan, More and the add sheet, screenshots each one, and fails on blank screens or crashes.

Releases are only published when all of these pass.
