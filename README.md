# Shreeji EMS

Employee Management System (attendance, advances, payroll, reporting).

## Documentation

- Product Requirements: [docs/01_PRD.md](docs/01_PRD.md)
- Technical Requirements: [docs/02_TRD.md](docs/02_TRD.md)
- Implementation Phases: [docs/03_MICROPHASES.md](docs/03_MICROPHASES.md)

## Setup

1. Copy `.env.example` to `.env.local` and fill in your Supabase URL and publishable/anon key (never put `service_role` in client env files).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run build` — Typecheck and build production bundle
- `npm run preview` — Preview production build
- `npm run typecheck` — Run TypeScript typechecking (`tsc -b --noEmit`)
- `npm run lint` — Run ESLint
- `npm run test` — Run Vitest unit/component tests
- `npm run e2e` — Run Playwright end-to-end tests
