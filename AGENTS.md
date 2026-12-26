# AGENTS.md

Project-specific guidance for coding agents working in `elio-lucky-draw` (Luck).

## Architecture

- Pure front-end Vue 3 + TypeScript + Vite SPA (no backend). Global and prize settings persist via `src/store/eventSettings.ts` and `safeConfigStorage`. The roster and uploaded media persist in IndexedDB via localforage. Local roster actions advance `rosterRevision` to schedule a save.
- 3D card wall and sphere animations run on Three.js (`three-css3d`) + `@tweenjs/tween.js` inside `src/views/Home/useCardWall.ts`. Draw logic lives in `src/views/Home/useDrawSession.ts`.
- Two build targets:
  - Standard web (`pnpm build` -> `dist/`): History router, `base: '/'`, includes Umami analytics from `index.html`.
  - Offline bundle (`pnpm build:file` -> `dist-file/`): Hash router, `base: './'`, `@vitejs/plugin-legacy`, strips the remote Umami script.
- SVG icons in `src/icons/*.svg` are inlined into a `<svg>` sprite at build time by a custom plugin in `vite.config.ts`.

## Commands

- `pnpm install --frozen-lockfile` — install dependencies (Node version in `.node-version`, pnpm in `packageManager`).
- `pnpm dev` — start local dev server on `http://localhost:6719`.
- `pnpm check` — required verification gate (`eslint` + `vitest run` + `vue-tsc --noEmit` + `vite build`).
- `pnpm build:file` — verify offline `dist-file/` bundle when touching routing, assets, `index.html`, or `vite.config.ts`.

## Security & Integrity Invariants

Do not weaken or bypass any of these safeguards:

- **Fair randomness**: Winner selection and card selection must use `src/utils/random.ts` (`crypto.getRandomValues` with rejection sampling). Never use `Math.random()` for draw outcomes.
- **Excel import/export**: SheetJS (`xlsx`) is pinned offline at `vendor/xlsx-0.20.3.tgz`. Keep imports in `src/workers/personImport.ts` (`checkWorkbookArchive` ZIP expansion guard before `parsePersonWorkbook`) and keep formula sanitization (`sanitizeSpreadsheetCell`) in `src/utils/personExport.ts`.
- **XSS prevention**: Do not render user/imported strings with `innerHTML` or `v-html`. Escape dynamic text passed to `vue-toast-notification` via `escapeHtml` (`src/utils/html.ts`), and render Markdown through `v-dompurify-html`.
- **Persistence & backup**: Pinia stores use `safeConfigStorage` (`src/utils/persistence.ts`) with Zod schemas (`src/utils/configSchema.ts`) and prototype-pollution checks (`hasUnsafeKeys`). Preserve corrupted bytes under `luck-recovery-*` keys and keep backup validation/rollback atomic in `src/utils/backup.ts`.
- **CSP (`public/_headers`)**: Only allow origins actively required by the app; do not re-add deprecated external asset hosts.

## Single Sources of Truth & Conventions

- Numeric bounds live in `src/utils/validation.ts` (`numericLimits`) and Excel import limits live in `src/utils/personImport.ts` (`importLimits`). Reuse them across Zod schemas, forms, and UI hints instead of duplicating literals.
- Shared media stores and helpers (`imageDbStore`, `audioDbStore`, `publicAssetUrl`, `formatMediaName`) live in `src/utils/mediaStore.ts`.
- `src/locales/zhCn.ts` and `src/locales/en.ts` must keep identical key sets (enforced by `src/locales/i18n.test.ts`). Default language is `zhCn`.
- Prize IDs are strings. `currentPrizeId` resolves to an entry in `prizeList` or `temporaryPrize` via `getCurrentPrize`. Use store actions to change selection. Winner history lives in `wins[]`. Legacy configuration and v1 backup migrations live in `src/utils/configSchema.ts`.
- Third-party bundled audio in `src/assets/audio/` is excluded from the MIT code license (see `src/assets/audio/README.md`).
