# POCKET

Monochrome personal finance app for Windows and Android (Tauri 2 + React + TypeScript + SQLite/SQLCipher).

> **Work in progress.** This first push contains:
> - `src/engine/`: the shared finance engine (integer minor units, BDT formatting, transfers, credit cards, refunds, budgets, recurring bills, CSV import/export, Monthly Plan budget-vs-actual). Covered by `tests/engine.test.ts` (13 passing).
> - `src/styles/`: design tokens (dark and light), the four-level frosted-glass material system, texture.
> - `src/data/`: storage contract, encrypted web fallback vault, Tauri bridge, store, seed data.
>
> Still to come: UI components and all screens, the Rust/SQLCipher backend, the build config.

Run the engine tests: `node --import tsx --test tests/engine.test.ts`
