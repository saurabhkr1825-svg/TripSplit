# TripSplit — Collaborative Trip Planner & Expense Splitter

**TripSplit** is a full-stack collaborative travel workspace that combines multi-stop route planning, interactive mapping, travel logistics, and deterministic group expense splitting with simplified peer-to-peer settlements.

- **Live Deployment:** https://tripsplit-platform.vercel.app
- **Source Repository:** https://github.com/saurabhkr1825-svg/TripSplit

---

## Table of Contents

1. [Problem Being Solved](#problem-being-solved)
2. [Key Features](#key-features)
3. [Technology Stack](#technology-stack)
4. [System Architecture](#system-architecture)
5. [Application Workflow](#application-workflow)
6. [Expense Splitting & Financial Logic](#expense-splitting--financial-logic)
7. [Late Joiner & Early Departure Handling](#late-joiner--early-departure-handling)
8. [Settlement Calculation](#settlement-calculation)
9. [Additional Features](#additional-features)
10. [Database Structure](#database-structure)
11. [Security & Access Control](#security--access-control)
12. [Local Development Setup](#local-development-setup)
13. [Environment Variables](#environment-variables)
14. [Supabase Configuration & Migrations](#supabase-configuration--migrations)
15. [Vercel Deployment](#vercel-deployment)
16. [Sample Rajasthan Trip Scenario](#sample-rajasthan-trip-scenario)
17. [Screenshots](#screenshots)
18. [Known Limitations and Future Improvements](#known-limitations-and-future-improvements)

---

## Problem Being Solved

Group trips typically fracture across disconnected chat threads, spreadsheets, and map pins:

- Travel itineraries and route adjustments live in one app while expenses live in another.
- Travelers join late (mid-trip) or leave early, yet naive expense splitters charge everyone equally across the entire trip.
- Shared upfront bookings (such as fixed accommodation costs) obey different participant rules from day-to-day meals and local transport.
- Floating-point currency math drops pennies/paise over dozens of splits, and unsimplified group debts create unnecessary person-to-person transfers.
- Currency changes or cross-currency expenses distort historical balances when conversion rates are not snapshotted.

TripSplit unifies trip planning, member lifecycle rules, multi-currency minor-unit accounting, and debt simplification into one collaborative workspace backed by PostgreSQL and Supabase Row-Level Security (RLS).

---

## Key Features

- **Collaborative Trip Workspace**: Create trips with base currency, date range, budget, and map theme; invite co-travelers via shareable `/join/:code` links.
- **Multi-Stop Itinerary & Interactive Route Map**: Organize day-by-day stops (`stay`, `food`, `sightseeing`, `transit`, `activity`), search coordinates via OpenStreetMap Nominatim, reorder stops across days, and view OSRM/fallback route legs on an interactive Leaflet map.
- **Equal, Exact, Percentage & Shares Splitting**: Split expenses four ways using exact integer minor-unit arithmetic (`paise`, `cents`, whole `yen`) with deterministic remainder distribution.
- **Late-Joiner & Early-Departure Protection**: Uses member `joinedAt` and `leftAt` timestamps to exclude travelers from ordinary expenses outside their active dates while allowing **Fixed Trip Costs** (`is_fixed_cost`) to be allocated to explicitly selected participants.
- **Minimum-Transfer Settlement Plan**: Calculates per-member net balances and computes simplified settlements (`simplifyDebts`) with **pending** and **confirmed** settlement tracking.
- **Multi-Currency Consistency & Snapshots**: Preserves each expense's original payment currency alongside its snapshotted exchange rate and base-currency minor-unit amount.
- **Realtime Sync & Fail-Closed Production Auth**: Synchronizes workspace changes across collaborators over Supabase Realtime while enforcing authenticated Supabase Cloud Mode in production.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript 5.7, Tailwind CSS v4 |
| Routing | React Router DOM v7 (`BrowserRouter`) |
| Mapping & Geocoding | Leaflet (`1.9.4`), `react-leaflet` (`5.0.0`), OpenStreetMap Nominatim, OSRM |
| Icons | `lucide-react` |
| Backend & Realtime | Supabase (`@supabase/supabase-js` v2 — PostgreSQL, Auth, RLS, RPC, Realtime CDC) |
| Build & Bundling | Vite 6 (`rollupOptions.manualChunks` for `react-vendor`, `leaflet-vendor`, `supabase-vendor`, `icons-vendor`) |
| Testing | Vitest 5 (`jsdom`), Testing Library (`@testing-library/react`, `@testing-library/jest-dom`) |

---

## System Architecture

```text
.
├── public/                     # Static favicon & web assets
├── screenshots/                # Screenshot capture guide (see screenshots/README.md)
├── scripts/
│   └── copy-routes.mjs         # Generates SPA route fallbacks (404.html & route directories) post-build
├── supabase/
│   └── migrations/             # Ordered PostgreSQL & RLS migrations (0001 through 0006)
├── src/
│   ├── __tests__/              # Integration, routing/CRUD, and Nominatim/map tests
│   ├── components/
│   │   ├── analytics/          # CategoryChart, DailyTrendChart, PaidVsConsumedChart
│   │   ├── expenses/           # BalancesAndSettlements, QuickExpenseModal, SettlementModal
│   │   ├── layout/             # AppShell, NotificationsPopover, ProfilePopover, ChangeLanguageMenu
│   │   ├── trips/              # CreateTripModal, TripMembersModal, SaveTemplateModal, TemplatePreviewModal, UseTemplateModal, AddStopModal, ItineraryTimeline, InteractiveRouteMap, LocationSearchInput, LogisticsPanel
│   │   └── ui/                 # Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBoundary, Modal, Skeleton, ToastContainer
│   ├── context/
│   │   └── AppContext.tsx      # Auth hydration, Cloud vs non-prod demo mode gating, Realtime subscriptions, CRUD actions
│   ├── lib/
│   │   └── supabase.ts         # Supabase client singleton, URL normalization & config validation
│   ├── pages/                  # Dashboard, Trips, TripWorkspace, Expenses, Analytics, Guides, Hotels, Auth, AuthCallback, JoinTrip, Settings, NotFound
│   ├── services/               # authService, tripRepository, expenseRepository, templateRepository, realtimeService, migrationService
│   ├── types/                  # Domain models (index.ts) & DB row mappers (database.ts)
│   └── utils/                  # currency.ts, settlements.ts, templates.ts, invites.ts, dates.ts, geo.ts + unit tests
├── .env.example                # Safe environment variable template
├── .gitignore                  # Excludes node_modules, dist, .env*, *.tsbuildinfo
├── package.json                # Dependencies and npm scripts
├── vercel.json                 # Vercel SPA rewrite to /index.html
├── vite.config.ts              # Vite build & vendor chunk configuration
└── vitest.config.ts            # Vitest config isolated from .env.local
```

### Runtime Mode Rules

- **Production (`import.meta.env.PROD === true`)**: Runs strictly in **Supabase Cloud Mode**. If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing, a placeholder, malformed, or points to a non-API dashboard URL, the app **fails closed** with a `Production Configuration Required` alert screen and never loads demo data or falls back to `localStorage`.
- **Local Development / Tests (`!PROD`)**: Uses Supabase Cloud Mode when valid env vars (or an injected test client) are active, and uses local demo fixtures only in non-production environments without Supabase credentials.

---

## Application Workflow

1. **Authenticate**: Unauthenticated visitors in Cloud/Production mode are routed to `/login` or `/register` (with email confirmation verification via `/auth/callback` and `redirect` preservation).
2. **Create or Join a Trip**:
   - Organizers create a trip via `CreateTripModal` (persisted atomically via `create_trip_with_admin` RPC so the creator becomes active `admin`).
   - Admins generate shareable invite links or codes (`/join/:code`) with role, expiry window, and optional `maxUses` cap.
   - Recipients preview the trip metadata via `preview_trip_invite` RPC before joining via `accept_trip_invite`.
3. **Plan Stops & Logistics**: Add day-indexed itinerary stops with Nominatim search, adjust stop order or move stops between days, set leg travel modes, and record transport/hotel bookings and checklist tasks.
4. **Log Group Expenses**: Record expenses in any of the 10 supported currencies, choose a split strategy (`Equal`, `Exact`, `%`, `Shares`), and optionally mark shared upfront costs as **Fixed Trip Cost**.
5. **Reconcile & Settle**: Review live member balances, toggle **Simplified** or **Direct** transfer plans, record settlement payments, confirm payments, and inspect end-of-trip analytics.

---

## Expense Splitting & Financial Logic

All monetary calculations operate in **integer minor units** (`toMinorUnits` / `fromMinorUnits` in `src/utils/currency.ts`) to prevent binary floating-point rounding errors:

- Supported currencies (`CURRENCY_META`): `USD`, `EUR`, `JPY` (`0` decimal places), `CAD`, `GBP`, `INR`, `AUD`, `CHF`, `SGD`, `THB`.
- Two-decimal currencies convert major units to integer cents/paise ($\times 100$); zero-decimal `JPY` stays in whole yen ($\times 1$).

### Implemented Splitting Methods (`computeSplits` in `src/utils/settlements.ts`)

1. **Equal (`equal`)**: Assigns uniform weight `1` to each selected participant and distributes `totalMinor` using `allocateMinorUnits`.
2. **Exact (`exact`)**: Converts each participant's manually entered amount via `toMinorUnits` (validated in `QuickExpenseModal` so entered shares sum to the expense total in minor units).
3. **Percentage (`percentage`)**: Uses each participant's entered percentage weight in `allocateMinorUnits(totalMinor, weights)`, storing both allocated split amount and percentage `rawValue`.
4. **Shares (`shares`)**: Uses positive share weights (e.g., `1`, `2`, `3`) in `allocateMinorUnits(totalMinor, weights)`.

### Largest Remainder (Hamilton) Allocation (`allocateMinorUnits`)

For `equal`, `percentage`, and `shares` splits (and cross-currency re-allocation via `allocateExpenseSplitsInCurrency`):

1. Compute exact real-valued quota for each participant:
   $$q_i = \frac{\text{totalMinor} \times w_i}{\sum_j w_j}$$
2. Take integer floor shares: $f_i = \lfloor q_i \rfloor$.
3. Compute leftover minor units: $r = \text{totalMinor} - \sum_i f_i$.
4. Sort participants by descending fractional remainder $(q_i - f_i)$, breaking ties deterministically by original participant index (`a.idx - b.idx`), and distribute `+1` minor unit to the first $r$ participants.

Result: whenever total weight is positive, $\sum_i \text{allocated}_i = \text{totalMinor}$ holds strictly with zero lost or invented minor units.

### Multi-Currency FX Snapshots

Each expense stores:
- Original amount (`amount_minor`) and `currency`
- Snapshot `base_currency` (`trips.base_currency`), `exchange_rate_to_base`, and `amount_in_base_minor`

When a trip's `base_currency` is changed (`rebaseExpenseCurrency` / `rebaseSettlementCurrency`), stored expenses are rebased deterministically in minor units to the new trip base currency while retaining their original payment currency and historical transaction details.

---

## Late Joiner & Early Departure Handling

Participant eligibility for ordinary dated expenses is enforced by `isMemberEligibleForExpense` and `getEligibleParticipantIds` in `src/utils/settlements.ts`:

```ts
expDay = expenseDate.slice(0, 10)
joinedDay = membership.joinedAt.slice(0, 10)
leftDay = membership.leftAt?.slice(0, 10)
```

- **Late-Joiner Protection**: If `expDay < joinedDay`, `isMemberEligibleForExpense` returns `false`. A member who joins on Day 4 is automatically excluded from ordinary Day 1–Day 3 expenses.
- **Early-Departure Handling**: If `leftAt` is recorded (e.g. an admin marks a member as `departed` via `TripMembersModal`), the member remains eligible on dates `<= leftDay` and is excluded for `expDay > leftDay`.
- **Inactive Members**: Members with `status === 'inactive'` and no `leftAt` timestamp are excluded from ordinary splits.
- **Explicit Participant Selection & Fixed Trip Costs (`is_fixed_cost`)**:
  - When **Fixed Trip Cost** is toggled ON (`isFixedCost = true`), `getEligibleParticipantIds(trip, expenseDate, true)` offers **all active trip members** regardless of `joinedAt` / `leftAt` dates (preventing date-window filtering from blocking upfront shared bookings).
  - The expense creator can explicitly check or uncheck individual travelers in `QuickExpenseModal` before saving, so only the explicitly selected participants (`expense_splits` rows) are charged.

### Illustrative Rajasthan Eligibility Behavior

Assume **Aman**, **Riya**, and **Karan** create/join the trip on Day 1, and **Neha** joins via invite on Day 4:

- **Jaipur Hotel Fixed Cost (`₹9,000`, `is_fixed_cost = true`)**: Recorded by the original three members before Neha joins (or explicitly checked only for `[Aman, Riya, Karan]` if edited later). Neha is **not** in `expense_splits` and is charged **₹0**.
- **Day 2 Dinner (`₹2,400`, ordinary expense, `is_fixed_cost = false`)**: Even if entered after Day 4 with `expenseDate = Day 2`, `Day 2 < Neha.joinedAt (Day 4)`, so Neha is marked `"Joined later"` and automatically excluded (`₹800` each for Aman, Riya, Karan).
- **Day 4 Scooter Rental (`₹1,200`, paid by Karan)**: `Day 4 >= joinedAt` for all four active members, so Aman, Riya, Karan, and Neha are all eligible and split `₹300` each.

---

## Settlement Calculation

### 1. Net Balance Conservation (`calculateMemberBalances`)

For every trip member in `targetCurrency`, working strictly in integer minor units:

$$\text{netMinor}_m = \text{paidMinor}_m - \text{consumedMinor}_m + \text{settlementsPaidMinor}_m - \text{settlementsReceivedMinor}_m$$

- **Pending settlements (`status === 'pending'`) are ignored** in balance and debt calculations until explicitly confirmed (`status === 'confirmed'`) via `confirmSettlement` (`confirmSettlementInDb`).
- For every expense, `allocateExpenseSplitsInCurrency` guarantees $\sum_i \text{consumed}_i = \text{paid}_{\text{expense}}$ in `targetCurrency`, so $\sum_m \text{netMinor}_m = 0$ always holds.

### 2. Debt Simplification (`simplifyDebts`)

`simplifyDebts` operates in two deterministic passes over non-zero minor-unit net balances:

1. **Pass 1 — Exact Pair Cancellation**: Sorts debtors (largest owed magnitude first) and creditors (largest receivable first), matching any debtor whose owed minor units exactly equals a creditor's receivable minor units into a single transfer (`1` transfer eliminates `2` members).
2. **Pass 2 — Greedy Two-Pointer Matching**: For remaining non-zero balances sorted descending by magnitude, repeatedly transfers $\min(\text{debtor}_i, \text{creditor}_j)$ from debtor $i$ to creditor $j$, advancing whichever pointer reaches `0`.

- **Transfer Bound**: Each matching step zeros out at least one remaining participant, and the final match zeros out both remaining participants because $\sum \text{netMinor}_m = 0$. Therefore, for $N$ members with non-zero net balances ($N \ge 2$), `simplifyDebts` emits **at most $N - 1$ transfers** (and fewer whenever exact pairs match in Pass 1). Note that Pass 2 is a fast polynomial-time greedy heuristic rather than an NP-hard arbitrary subset-sum solver.
- **Zero-Balance & Switching Mode**: Settled members (`netMinor === 0`) emit zero transfers; the UI also provides a **Direct** view (`calculateDirectDebts`) comparing unsimplified pairwise balances alongside **Simplified**.

### Worked Rajasthan Numbers

Suppose **Aman** paid the ₹9,000 Jaipur hotel (shared by Aman, Riya, Karan), **Riya** paid the ₹2,400 Day 2 dinner (shared by Aman, Riya, Karan), and **Karan** paid the ₹1,200 Day 4 scooter rental (shared by all 4):

| Member | Paid | Consumed Breakdown | Total Consumed | Net Balance |
| --- | ---: | --- | ---: | ---: |
| **Aman** | ₹9,000 | ₹3,000 (hotel) + ₹800 (dinner) + ₹300 (scooter) | ₹4,100 | **+₹4,900** (owed) |
| **Riya** | ₹2,400 | ₹3,000 (hotel) + ₹800 (dinner) + ₹300 (scooter) | ₹4,100 | **-₹1,700** (owes) |
| **Karan** | ₹1,200 | ₹3,000 (hotel) + ₹800 (dinner) + ₹300 (scooter) | ₹4,100 | **-₹2,900** (owes) |
| **Neha** | ₹0 | ₹0 (hotel) + ₹0 (dinner) + ₹300 (scooter) | ₹300 | **-₹300** (owes) |

Simplified transfers generated by `simplifyDebts`:
1. **Karan → Aman:** `₹2,900`
2. **Riya → Aman:** `₹1,700`
3. **Neha → Aman:** `₹300`

Total transfers: **3** ($\le N - 1$ for 4 non-zero balances; balances zero out once confirmed).

---

## Additional Features

Verified in the current codebase:

- **Multi-Stop Itinerary Planning** (`ItineraryTimeline`, `AddStopModal`): Day-by-day stop creation, editing, deletion, up/down reordering, and cross-day stop moves.
- **Interactive Map & Route Geometry** (`InteractiveRouteMap`, `LocationSearchInput`, `src/utils/geo.ts`): Leaflet map with numbered stop markers, Nominatim location search (debounced autocomplete + manual coordinate fallback), OSRM driving/transit/walking route fetching with straight-line haversine distance fallback.
- **Transport Modes per Route Leg**: Track `flight`, `train`, `ferry`, `drive`, `walk`, or `transit` per stop leg.
- **Shareable Trip Invitations & Previews** (`TripMembersModal`, `JoinTripPage`, `src/utils/invites.ts`): Code/URL sharing, WhatsApp share link formatting, Web Share API support, invite expiration (`24 hours` / `7 days` / `30 days`), optional usage caps (`unlimited`, `1`, `5`, `10`), revocation, role switching (`admin`/`member`), and authenticated invite preview before joining.
- **Custom Trip Templates & Starter Catalog** (`GuidesPage`, `SaveTemplateModal`, `TemplatePreviewModal`, `UseTemplateModal`):
  - **Save Existing Trips as Templates**: Click **Save as Template** inside any trip workspace (or **Save Template** on a trip card) to copy reusable trip metadata, day-by-day stops, coordinates, arrival/departure times, derived stay durations, stop notes, leg transport modes, and sanitized logistics outlines (without booking confirmation numbers). Financial and personal records—expenses, splits, balances, settlements, invites, and members—are never copied.
  - **Explore & My Templates Management**: Switch between **Explore Templates** (curated guides) and **My Templates** on `/templates` to filter/search templates, inspect a **read-only Preview** (itinerary timeline + Leaflet route map), edit template metadata/stops/day assignments/transport modes, delete owned templates with confirmation, or create custom templates from scratch (`private` or `public` visibility).
  - **Create Trips From Templates**: Selecting **Use Template** launches `UseTemplateModal` to set a new trip name, destination, start/end dates, and base currency. Cloud Mode runs the atomic `create_trip_from_template` PostgreSQL RPC to generate fresh IDs, recalculate calendar dates across days, assign the caller as active trip `admin`, preserve stop order and leg transport modes, and roll back cleanly on failure without altering the original template.
- **Stays Reference Catalog** (`HotelsPage`): Curated reference stays view with currency display conversion.
- **Travel Logistics & Checklists** (`LogisticsPanel`, `TripWorkspacePage`): Track `flight`, `train`, `ferry`, `hotel`, `rental`, and `other` reservations (`Confirmed`/`Pending`) plus shared trip checklists (`Documents`, `Packing`, `Bookings`) with member assignment.
- **Budget Tracking & End-of-Trip Analytics** (`DashboardPage`, `AnalyticsPage`): Per-trip budget utilization bars, `PaidVsConsumedChart`, `CategoryChart`, `DailyTrendChart`, and global normalized-currency toggle.
- **Live Collaboration & Activity History**: Supabase Realtime subscriptions (`subscribeToWorkspaceRealtime`) across collaborative tables plus persisted `activity_logs` feed.
- **Resilient Loading & Error Handling**: Top-level `ErrorBoundary`, route-level skeletons (`DashboardSkeleton`, `TripsPageSkeleton`, `TripWorkspaceSkeleton`, `ExpensesPageSkeleton`, `AnalyticsPageSkeleton`), genuine empty states, and retryable `WorkspaceErrorState`.

---

## Database Structure

Schema defined across `supabase/migrations/0001_initial_schema.sql` through `0007_trip_templates.sql` (**13 tables**):

| Table | Purpose & Key Relationships |
| --- | --- |
| `profiles` | User profile & preferences synced to `auth.users(id)` (`preferred_currency`, `language`, avatar metadata). |
| `trips` | Trip metadata, `base_currency`, `budget_minor`, date bounds (`end_date >= start_date`), `days` JSONB, `created_by -> profiles`. |
| `trip_members` | Join table (`trip_id`, `user_id`, `role`, `status` in `active`/`inactive`/`departed`, `joined_at`, `left_at`, constraint `left_at >= joined_at`). |
| `trip_invites` | Invite codes (`code`, `role`, `expires_at`, `max_uses`, `use_count`, `revoked_at`) scoped to `trips(id)`. |
| `itinerary_stops` | Ordered day stops (`day_index`, `sort_order`, `category`, optional paired `lat`/`lng`, `transit_to_next` JSONB). |
| `travel_logistics` | Bookings and transit legs (`type`, `direction`, `confirmation_number`, `status`). |
| `checklist_items` | Grouped tasks (`Documents`, `Packing`, `Bookings`) optionally assigned to `profiles(id)`. |
| `expenses` | Expense headers (`amount_minor`, `currency`, `base_currency`, `exchange_rate_to_base`, `amount_in_base_minor`, `expense_date`, `split_type`, `is_fixed_cost`, `paid_by -> profiles`, optional `linked_stop_id`). |
| `expense_splits` | Per-member split rows (`expense_id`, `member_id`, `amount_minor`, optional `raw_value`), unique per `(expense_id, member_id)`. |
| `settlements` | Reimbursements (`from_member_id`, `to_member_id`, `from <> to`, `amount_minor`, FX snapshot, `method`, `status` `pending`/`confirmed`, `confirmed_at`, `confirmed_by`). |
| `activity_logs` | Audit trail per trip (`type`: `expense`, `itinerary`, `settlement`, `member`, `actor_id`, optional `amount_minor`/`currency`). |
| `trip_templates` | Reusable trip templates (`owner_id -> profiles`, optional `source_trip_id`, `name`, `description`, `destination`, `category`, `base_currency`, `estimated_budget_minor`, `duration_days`, `visibility` `private`/`public`, `days_meta`, `reusable_logistics`). |
| `trip_template_stops` | Ordered template stops (`template_id -> trip_templates` cascade, `day_number >= 1`, unique `(template_id, day_number, sort_order)`, paired `latitude`/`longitude`, `stay_duration`, `transit_to_next`). |

### Key Database Functions & Triggers

- `handle_new_user()` (`AFTER INSERT ON auth.users`): Automatically initializes `public.profiles` on user signup.
- `set_updated_at()`: Maintains `updated_at` timestamps across mutable tables.
- `create_trip_with_admin(...)` (`SECURITY DEFINER`): Atomically inserts a trip, adds the caller as `admin` in `trip_members`, and writes an initial activity entry.
- `create_trip_from_template(...)` (`SECURITY DEFINER`, Migration `0007`): Atomically validates template ownership or `public` visibility, generates fresh trip and stop IDs, recalculates `days` from the chosen `start_date`/`end_date`, preserves stop ordering, coordinates, and leg transport modes, assigns the caller as active `admin`, and never copies old expenses, settlements, or members.
- `preview_trip_invite(p_code)` (`SECURITY DEFINER`, Migration `0005`): Safely validates an invite code for authenticated recipients (`active`, `expired`, `revoked`, `exhausted`, `invalid`, `already_member`) and returns limited trip preview fields without exposing full trip records.
- `accept_trip_invite(p_code)` (`SECURITY DEFINER`): Locks the invite row (`FOR UPDATE`), checks revocation/expiry/usage caps, upserts active membership in `trip_members`, increments `use_count`, and logs membership activity.

---

## Security & Access Control

- **Authentication**: Email/password sign-up & sign-in (`authService.ts`), session persistence, email verification via `/auth/callback`, and complete client state reset on logout or account switch.
- **Row-Level Security (RLS)**: Enabled on **all 13 tables** (`0002_rls_and_invites.sql` & `0007_trip_templates.sql`), using membership helper functions (`is_trip_member`, `is_active_trip_member`, `is_trip_admin`) for trips and owner/visibility checks (`owner_id = (select auth.uid())` / `visibility = 'public'`) for custom templates and template stops.
- **Security Hardening (`0004_security_and_perf_hardening.sql`)**: Pins `search_path = public` on all security-definer/trigger functions, revokes `PUBLIC`/`anon` execute privileges on application RPCs and triggers, optimizes RLS predicates with `(select auth.uid())`, splits write policies, and adds foreign-key indexes.
- **Invite Preview Isolation (`0005_invite_preview_rpc.sql`)**: Callable only by `authenticated` users (explicitly revoked from `anon` and `PUBLIC`).
- **Fail-Closed URL & Config Validation (`src/lib/supabase.ts`)**: Rejects missing, placeholder, dashboard (`supabase.com/dashboard/...`), query-string, or invalid-protocol URLs in production, and normalizes accidentally appended Supabase service subpaths (such as `/rest/v1`) to the root project origin (`https://<project-ref>.supabase.co`).

---

## Local Development Setup

### Prerequisites

- Node.js 20+ and npm
- A Supabase project (for Cloud Mode / multi-user collaboration)

### Commands (Run from Repository Root)

```bash
# Install dependencies
npm install

# Configure environment variables (see below)
cp .env.example .env.local

# Start local Vite dev server
npm run dev

# Run TypeScript compiler checks
npx tsc --noEmit

# Run the Vitest test suite once
npm test -- --run

# Watch mode during development
npm run test:watch

# Build production bundle (tsc -b && vite build && node scripts/copy-routes.mjs)
npm run build

# Preview production dist/ bundle locally
npm run preview
```

---

## Environment Variables

Copy `.env.example` to `.env.local` for local Cloud Mode development:

```env
# Supabase Configuration (required for production backend mode)
# Find these in your Supabase Dashboard -> Project Settings -> API
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key
```

Where to find values in **Supabase Dashboard → Project Settings → API**:
- **Project URL** → `VITE_SUPABASE_URL` (must be the root project URL, e.g. `https://<project-ref>.supabase.co` — **do not append `/rest/v1`**).
- **Project API Keys (`anon` / publishable key)** → `VITE_SUPABASE_ANON_KEY` (never place `service_role` or secret keys in frontend env vars).

Rules enforced by the application:
- `.env.local` is ignored by `.gitignore` and never committed.
- **Production requires valid `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`** at build time. If missing or invalid in production, TripSplit **fails closed** with `Production Configuration Required` rather than falling back to sample/localStorage data.

---

## Supabase Configuration & Migrations

Run migrations in `supabase/migrations/` in **exact numeric order** via Supabase SQL Editor or Supabase CLI (`supabase db push`):

| Order | File | Summary |
| --- | --- | --- |
| 1 | `0001_initial_schema.sql` | Creates the 11 core tables, check constraints, indexes, and triggers (`set_updated_at`, `handle_new_user`). |
| 2 | `0002_rls_and_invites.sql` | Enables RLS on all 11 tables, creates `is_trip_member` / `is_active_trip_member` / `is_trip_admin`, RLS policies, and `create_trip_with_admin` / `accept_trip_invite` RPCs. |
| 3 | `0003_realtime_publication.sql` | Sets `REPLICA IDENTITY FULL` and adds collaborative tables to `supabase_realtime`. |
| 4 | `0004_security_and_perf_hardening.sql` | Hardens `search_path`, revokes `anon`/`PUBLIC` RPC access, optimizes `(select auth.uid())` RLS policies, and indexes FKs. |
| 5 | `0005_invite_preview_rpc.sql` | Adds authenticated `preview_trip_invite(p_code)` RPC for pre-join invite inspection. |
| 6 | `0006_fixed_trip_costs.sql` | Adds `is_fixed_cost boolean not null default false` to `public.expenses`. |
| 7 | `0007_trip_templates.sql` | Creates `trip_templates` and `trip_template_stops`, RLS policies, Realtime publication entries, and atomic `create_trip_from_template` RPC. |

### Supabase Auth Redirect Configuration

In **Supabase Dashboard → Authentication → URL Configuration**:
- **Site URL**: `https://tripsplit-platform.vercel.app` (or `http://localhost:5173` locally)
- **Redirect URLs**:
  - `http://localhost:5173/auth/callback`
  - `https://tripsplit-platform.vercel.app/auth/callback`
  - `https://tripsplit-platform.vercel.app/join/*`

---

## Vercel Deployment

The repository includes `vercel.json` at repo root to support client-side routing across all React Router paths:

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

### Vercel Project Configuration

- **Framework Preset:** `Vite`
- **Root Directory:** `./` (the GitHub repository root already contains `package.json`, `vite.config.ts`, `vercel.json`, and `src/`)
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables (Production & Preview):**
  - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
  - `VITE_SUPABASE_ANON_KEY` = `<your-supabase-anon-or-publishable-key>`

Trigger a fresh deploy after saving or updating `VITE_*` variables so Vite bakes them into the client bundle.

---

## Sample Rajasthan Trip Scenario

End-to-end walkthrough verifying TripSplit's collaboration, route, and financial rules:

1. **Trip Creation**: Aman signs in and creates *"Rajasthan Heritage Trail"* (`INR`, 5 days). `create_trip_with_admin` makes Aman active `admin`.
2. **Initial Members Join**: Aman generates an invite link in `TripMembersModal`; Riya and Karan register/sign in and join on Day 1 (`joined_at` = Day 1, `status = 'active'`).
3. **Fixed Hotel Cost**: Aman records `"Jaipur Hotel"` (`₹9,000`, Category: `Accommodation`, **Fixed Trip Cost** checked) across `[Aman, Riya, Karan]` (`₹3,000` each). A **Fixed Cost** badge appears in the ledger.
4. **Day 2 Expense**: Riya adds `"Day 2 Dinner"` (`₹2,400`, Equal split) across eligible Day 2 members `[Aman, Riya, Karan]` (`₹800` each).
5. **Itinerary Insertion**: Aman or Riya opens the Itinerary & Map view, searches **Ajmer** via Nominatim, inserts it between Jaipur and Pushkar/Udaipur, and selects `drive` / `train` mode for the leg.
6. **Late Joiner on Day 4**: Neha opens the invite link, logs in with redirect preserved back to `/join/:code`, and joins on Day 4 (`joined_at` = Day 4).
   - Historical expenses (`Jaipur Hotel` and `Day 2 Dinner`) remain unchanged (`Neha = ₹0`).
   - Creating or inspecting an earlier Day 2 expense shows Neha disabled with `"Joined later"` (`isMemberEligibleForExpense` excludes her).
7. **Day 4 Shared Expense**: Karan records `"Scooter Rental"` (`₹1,200`, `expenseDate = Day 4`). All four eligible travelers `[Aman, Riya, Karan, Neha]` are selected (`₹300` each).
8. **Balances & Settlement**:
   - Net balances: Aman `+₹4,900`, Riya `-₹1,700`, Karan `-₹2,900`, Neha `-₹300` (zero-sum = `0`).
   - Simplified Settlement Plan displays **3 transfers** to Aman (`₹2,900` from Karan, `₹1,700` from Riya, `₹300` from Neha); confirming settlements marks balances settled.

---

## Screenshots

## Application Screenshots

### Dashboard
![Dashboard](screenshots/dashboard.png)

### Trip Management
![My Trips](screenshots/my-trips.png)

### Itinerary and Route Map
![Itinerary Map](screenshots/itinerary-map.png)

### Expense Tracking
![Expense Overview](screenshots/expense-overview.png)

![Expense Ledger](screenshots/expense-ledger.png)

### Balances and Settlement
![Balances](screenshots/balances-settlement.png)

### Analytics
![Analytics](screenshots/analytics-overview.png)

### Trip Templates
![Trip Templates](screenshots/trip-templates.png)

---

## Known Limitations and Future Improvements

### Current Limitations

- **Routing (`src/utils/geo.ts`)**: `computeRouteLeg` queries the public OSRM routing API (`router.project-osrm.org/route/v1/driving`) only when a leg's transport mode is `drive`. Non-driving modes (`flight`, `train`, `ferry`, `walk`, `transit`) and failed driving requests fall back to straight-line Haversine distance (`estimateStraightLineRoute`) using fixed heuristic speeds rather than live transit schedules, pedestrian graphs, or flight timetables.
- **Geocoding & Maps (`src/utils/geo.ts`, `InteractiveRouteMap.tsx`)**: Place autocomplete (`searchPlaces`) relies on OpenStreetMap Nominatim (throttled client-side to 1 request/second with session caching), and interactive map tiles load from `tile.openstreetmap.org`. Rate limits, outages, or lack of internet connectivity affect map/search loading, though users can enter coordinates manually.
- **Currency Conversion (`src/utils/currency.ts`, `QuickExpenseModal.tsx`)**: Default cross-currency conversion uses a static reference table (`CURRENCY_META` across 10 currencies) combined with user-editable FX rate inputs snapshotted per expense/settlement. Snapshotted rates are accounting estimates and may differ from live bank, card, or payment-provider FX rates; conversion does not execute an actual financial exchange.
- **Payments (`SettlementModal.tsx`, `BalancesAndSettlements.tsx`)**: Settlement plans compute suggested peer-to-peer transfers and store payment method labels (`Wise`, `Venmo`, `Bank Transfer`, `Cash`, `Card`) with `pending` or `confirmed` status. TripSplit does not connect to banks, UPI, Stripe, or wallet APIs—members settle externally and record/confirm transfers in the ledger.
- **Notifications (`NotificationsPopover.tsx`, `AppContext.tsx`)**: Collaborative actions persist to `activity_logs` (shown in the Dashboard activity feed) and surface interactive toast banners (`ToastContainer`). The header bell (`NotificationsPopover`) renders client-side in-memory `notifications` (seeded only in non-production demo mode; empty in production Cloud Mode), and the app does not send Web Push, SMS, or transactional notification emails beyond Supabase Auth email confirmation.
- **Collaboration & Offline Access (`realtimeService.ts`, `AppContext.tsx`)**: Supabase Realtime (`postgres_changes` debounced at `250 ms`) triggers workspace re-fetches across active trip members, while row updates follow standard database last-write-wins persistence without field-level CRDT merging or optimistic version locks. Template stop edits in `updateCustomTemplateInDb` replace stops via delete-and-reinsert with compensating restore on insert failure rather than a single stored-procedure diff. Production builds require live Supabase connectivity and do not provide an offline IndexedDB write queue or service-worker cache.
- **Mobile Experience (`AppShell.tsx`, `GetAppMenuButton.tsx`)**: TripSplit is a responsive web application tailored for desktop and mobile viewports (with a collapsible mobile drawer). No native iOS/Android mobile binary or installable PWA offline runtime is implemented (`GetAppMenuButton` renders a UI companion preview menu only).
- **Member Join Timestamp & Solver Heuristic (`TripMembersModal.tsx`, `settlements.ts`)**: `joined_at` is set dynamically by PostgreSQL on trip creation or invite redemption (`now()`); admins can mark members `departed` (`left_at`) or `inactive` in the UI, but there is no manual `joined_at` backfill date picker. Debt simplification (`simplifyDebts`) uses exact 1-to-1 pair cancellation followed by $O(N \log N)$ greedy matching (guaranteed $\le N - 1$ transfers for $N$ non-zero balances) rather than exponential subset-sum partitioning.
- **External Dependencies**: Production availability depends on third-party infrastructure: **Supabase** (PostgreSQL, Auth, RLS, Realtime), **Vercel** (hosting and SPA routing), **OpenStreetMap Tiles**, **Nominatim**, and **Project OSRM**.

### Future Improvements

- **Live Multi-Modal Routing & Map Caching**: Add dedicated walking/cycling/transit routing profiles alongside offline tile/route caching via a PWA service worker.
- **Live FX Rate Sync**: Fetch and refresh daily/live reference exchange rates while preserving immutable per-expense FX snapshots.
- **Database-Backed & Multi-Channel Notifications**: Persist per-user unread notifications in PostgreSQL (driven by `activity_logs` or triggers) with optional Web Push and email digests.
- **Payment Deep-Links & Settlement Requests**: Add UPI / Wise / Venmo payment deep-links with optional receipt attachments and receiver-side confirmation requests.
- **Optimistic Concurrency & Admin Date Controls**: Add row version checks (`updated_at` / version guards) for concurrent edits and an optional admin control to adjust member `joined_at` dates when onboarding existing groups.
- **Offline Sync Queue**: Add IndexedDB local queuing with background reconciliation so travelers can log stops and expenses in low-connectivity regions.
