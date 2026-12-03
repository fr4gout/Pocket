# Changelog

Each release's notes are taken from its section here: they appear on the GitHub release page and
in **Settings → App updates** before you install. Add a section for the new version before
running `npm run release`; the build stops if it's missing.

## [1.2.0] - 2026-12-04

### New: reconcile your accounts the way your budget sheet does
- **Balance check now shows one total gap.** Type what your wallet, bank and bKash/Nagad/Rocket really hold. POCKET compares the total with what it expected and shows a single number: spent but not recorded, or more than recorded.
- **Retrace your steps while the gap shrinks.** Tap *Add spending I remember* (or *Add money I got*). Everything you add during the check is listed on the same card, and the gap updates straight away.
- **Put the rest in Extra.** Whatever you can't explain goes into your *Extra* category in one tap, so the Monthly Plan's Extra line picks it up. If you have more money than recorded, *Take it off Extra* (like a minus line on the sheet) or record it as income.
- **Money on the wrong account is moved, not counted twice.** If one account is short and another is over by the same amount, POCKET records a transfer between them instead of fake spending plus fake income.
- **Worth in cash:** when you count bKash, Nagad or Rocket, the card also shows what your money is worth after the agent cash-out charge.

### Smoother
- **Unlocking no longer freezes.** PIN checking (Argon2id) and every save now run in the background, away from the screen, so the keypad, the dots and the opening animation keep moving.
- **New opening animation** after the PIN: the lock screen fades and grows away from the PIN while the app rises underneath, using GPU-only effects that stay smooth on mid-range phones.
- Lighter lock screen: removed full-screen blurs that were recalculated every frame.

### New: About
- **About** screen (sidebar on desktop, More on Android): who made POCKET with links to GitHub, Facebook, Instagram and the Discord community, the app version, and the Claude Code credit.

### Fixed
- Balance check: the Save bar no longer covers or overflows the accounts. It now sits just above the tab bar, cards fade out beneath it, and the list scrolls fully clear of it.
- Pages no longer keep a leftover animation transform after opening. This was what pushed pinned bars out of place, and it also kept dozens of GPU layers alive for no reason.
- The month switcher is hidden on screens where the month doesn't matter (Balance check, Settings, Bills, Goals and others).
- Phone: sub-pages show a single Back arrow (in the top bar) instead of two.

### Also in this release
- **Plan:** edit a line's Actual directly (0 clears it), and delete transactions from the line sheet.
- **Back navigation everywhere:** Android back button/gesture, mouse back button and Alt+←.
- **Backups save reliably** and confirm where the file went.
- Themed dropdowns and scrollbars.
- **Desktop:** compact or expanded sidebar, full-screen layout, and F11 for full screen.
- **Settings → App updates** shows what's new before you install.

## [1.1.2] - 2026-12-03
- Plan editing: change budgets in place, tap an Actual to see and edit the transactions behind it.
- In-app updates from GitHub Releases (Windows updates in place; Android opens the new APK).
- 6-digit PIN that unlocks on the last digit; fingerprint fixes.
- New lock screen and tab bar design.

## [1.1.1] - 2026-12-02
- Quick money in/out on every account, account chips with balances, Today/Yesterday date chips.
- Name your bank, with suggestions for Bangladeshi banks.
- Sort forgotten expenses in one tap, check results, snooze the check reminder.
- Tab bar highlight sits exactly behind the active icon.

## [1.1.0] - 2026-12-02
- Balance check for forgotten spending.
- Accounts grouped as Cash, Bank and Mobile banking.
- Transfer fees (e.g. bKash cash-out) recorded as spending.
- Add every account at once on first run.
- Smoother motion.

## [1.0.1] - 2026-12-02
- Fixed a black screen on launch.
- Android: system bars, display cutouts and the keyboard handled properly.
- Mobile keyboard no longer covers the onboarding or lock buttons.
- Amount field fixes, vector taka sign everywhere, rendering performance.

## [1.0.0] - 2026-12-02
- First release for Windows and Android.
