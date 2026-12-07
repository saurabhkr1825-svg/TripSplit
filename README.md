# TripSplit — Collaborative Trip Planner & Expense Splitter

TripSplit is a collaborative travel workspace that unifies multi-stop itinerary planning, interactive Leaflet route mapping, travel logistics, and multi-currency group expense splitting with minimum-payment settlement optimization.

## Key Capabilities

- **Authentication & User Profiles**: Email/password registration and sign-in via Supabase Auth, email confirmation handling (`/auth/callback`), persisted session restoration, and synced user preferences (`preferredCurrency`, `language`).
- **Collaborative Trips & Invite Links**: Create trips with base currency, dates, and budgets; generate shareable invite codes/links (`/join/:inviteCode`) with usage limits, expiration, post-login redirect preservation, and role-based member management (`admin` / `member`).
- **Multi-Stop Itinerary & Interactive Map**: Day-by-day route management backed by Leaflet + `react-leaflet`, Nominatim location geocoding (`LocationSearchInput`), stop reordering across days, and OSRM route geometry visualization.
- **Travel Logistics & Checklists**: Manage transport legs/bookings (`travel_logistics`) and group packing/prep tasks (`checklist_items`).
- **Flexible Group Expense Splitting**:
  - Supports **Equal**, **Exact**, **Percentage**, and **Shares** split modes using deterministic integer minor-unit arithmetic (no floating-point rounding drift).
  - Supports **Late Joining** and **Early Departure** eligibility windows (`joinedAt`, `leftAt`) for day-scoped expenses.
  - Supports **Fixed Trip Costs** (`is_fixed_cost`) allocated to explicitly selected trip members without date-based exclusion, defaulting to all active members.
- **Currency Consistency & FX Snapshots**: Expenses store their original payment currency (`currency`, `amount_minor`), FX conversion rate (`fx_rate`), and base-currency snapshot (`base_currency_snapshot`, `amount_in_base_minor`) so trip totals, analytics, and balances remain deterministic even when a trip's base currency changes.
- **Minimum-Payment Settlement Optimization**: Computes member net balances in minor units and generates a minimal set of peer-to-peer transfer recommendations, with settlement recording and payment confirmation.
- **End-of-Trip Analytics**: Category breakdowns, paid-vs-consumed member comparisons, budget pacing, and settlement progress charts.
- **Supabase Realtime & RLS Isolation**: Row-Level Security across all 11 tables plus live workspace synchronization (`postgres_changes`) for itineraries, expenses, splits, settlements, and members.
- **Resilient Loading & Error Handling**: Top-level React `ErrorBoundary`, route-level loading skeletons, empty states, and retryable network error banners.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| UI Framework | React 19, TypeScript 5, Tailwind CSS v4 |
| Routing | React Router DOM v7 (`BrowserRouter`) |
| Mapping & Routing | Leaflet, `react-leaflet`, OpenStreetMap Nominatim, OSRM |
| Icons | `lucide-react` |
| Backend & Realtime | Supabase (`@supabase/supabase-js` v2 — Postgres, Auth, RLS, RPC, Realtime) |
| Build Tooling | Vite 6 (`rollupOptions.manualChunks` vendor splitting for React, Leaflet, Supabase, Icons) |
| Testing | Vitest + React Testing Library (`jsdom`) |

---

## Architecture Overview

```text
app/
├── public/                     # Static assets & icons
├── scripts/
│   └── copy-routes.mjs         # Generates SPA route fallbacks (404.html & route dirs) post-build
├── supabase/
│   └── migrations/             # Ordered SQL migrations (0001 through 0006)
├── src/
│   ├── components/             # Domain UI components (analytics, expenses, itinerary, map, trips, ui)
│   ├── context/
│   │   └── AppContext.tsx      # Auth state, Cloud vs local fallback loading, Realtime subscriptions, CRUD actions
│   ├── pages/                  # Route views (Dashboard, Trips, TripWorkspace, Expenses, Balances, Settlement, Analytics, Auth, JoinTrip)
│   ├── services/               # Supabase repositories & auth service (authService, tripRepository, expenseRepository, inviteService, realtimeService)
│   ├── types/                  # Domain interfaces & Supabase schema types
│   └── utils/                  # Currency minor-unit math, settlement solver, invite helpers, date & geo utilities
├── .env.example                # Environment variable template (no real secrets)
├── vercel.json                 # Vercel SPA rewrite configuration
├── vite.config.ts              # Vite build & manual chunk splitting config
└── vitest.config.ts            # Vitest configuration (isolated from local .env during unit/integration tests)
```

### Cloud Mode vs. Local Fallback

When `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured, TripSplit runs in **Cloud Mode** (authenticated routes protected by Supabase Auth, data persisted via Supabase Postgres + RLS, live updates via Supabase Realtime). When Supabase environment variables are absent, tests/local preview can operate without cloud credentials using the local repository fallback.

---

## Local Setup

### Prerequisites

- Node.js 20+ and npm
- A Supabase project (for Cloud Mode / multi-user collaboration)

### Installation

```bash
cd app
npm install
```

### Environment Variables

Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:

```bash
cp .env.example .env.local
```

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key
```

> **Security Note:** `.env.local` is ignored by `.gitignore` and must never be committed. Only the anonymous/publishable Supabase client key (`VITE_SUPABASE_ANON_KEY`) belongs in frontend configuration; never expose `service_role` keys in client code.

### Development & Verification Scripts

```bash
# Start local Vite dev server
npm run dev

# Run TypeScript type checking
npx tsc --noEmit

# Run the full Vitest unit & integration test suite
npm test -- --run

# Build production bundle (tsc -b + vite build + copy-routes.mjs)
npm run build

# Preview production dist/ bundle locally
npm run preview
```

---

## Database Migrations (`supabase/migrations/`)

Run these SQL migrations in exact numeric order via the Supabase SQL Editor or Supabase CLI (`supabase db push`) against a fresh Supabase Postgres project:

| Migration | Purpose |
| --- | --- |
| `0001_initial_schema.sql` | Creates the 11 core application tables (`profiles`, `trips`, `trip_members`, `trip_invites`, `itinerary_stops`, `travel_logistics`, `checklist_items`, `expenses`, `expense_splits`, `settlements`, `activity_logs`), constraints, and base schema triggers. |
| `0002_rls_and_invites.sql` | Enables Row-Level Security (RLS) on all tables, defines membership helper functions (`is_trip_member`, `is_trip_admin`), enforces least-privilege trip/expense/settlement policies, and adds invite redemption RPCs. |
| `0003_realtime_publication.sql` | Sets `REPLICA IDENTITY FULL` and adds collaborative tables (`trips`, `trip_members`, `trip_invites`, `itinerary_stops`, `travel_logistics`, `checklist_items`, `expenses`, `expense_splits`, `settlements`, `activity_logs`) to the `supabase_realtime` publication. |
| `0004_security_and_perf_hardening.sql` | Tightens search paths, RLS performance indexes, and authorization checks for production security hardening. |
| `0005_invite_preview_rpc.sql` | Adds an authenticated invitation preview RPC so invite recipients can inspect trip metadata safely before joining without exposing full trip tables. |
| `0006_fixed_trip_costs.sql` | Adds `is_fixed_cost boolean not null default false` to `public.expenses` to persist fixed-cost allocations across trip members. |

### Supabase Auth URL Configuration

In **Supabase Dashboard → Authentication → URL Configuration**, add your local and deployed origins so email confirmation and invite links redirect properly:

- **Site URL**: `https://your-production-domain.vercel.app` (or `http://localhost:5173` during local dev)
- **Additional Redirect URLs**:
  - `http://localhost:5173/auth/callback`
  - `https://your-production-domain.vercel.app/auth/callback`
  - `https://your-production-domain.vercel.app/join/*`

---

## Deployment (Vercel)

The repository includes `app/vercel.json` configured to rewrite all client-side React Router routes to `/index.html`:

```json
{
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```

### Vercel Project Settings

1. Import the repository into Vercel and set the **Root Directory** to `app`.
2. Framework Preset: **Vite**
3. Build Command: `npm run build`
4. Output Directory: `dist`
5. Add environment variables in Vercel Project Settings:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
6. Ensure migrations `0001`–`0006` are applied to your Supabase project and your Vercel URL is added to Supabase Auth Redirect URLs before deploying.
