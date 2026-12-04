# Family Christmas Wishlist

A shared, invite-only family Christmas wishlist app built with **React**, **TypeScript**, **Vite**, and **Supabase**—designed for both web browsers and a future **Capacitor** Android APK.

## Architecture Overview

- `src/domain/`: Pure domain models, validation rules, error codes, and port interfaces (framework-free).
- `src/infrastructure/`: Supabase username/password Auth (`signInWithPassword` backed by `<username>@macorol.wishlist`), RPC wishlist adapter, private Realtime Broadcast adapter (`realtimeGateway.ts`), organizer member-management Edge Function adapter, browser/platform lifecycle adapters, plus a dev-only preview adapter (`?preview=family`).
- `src/application/`: Session persistence/resume (`useAuthSession`), private Realtime coalescing (`useFamilyRealtime`), and synchronized optimistic/polling hooks (`useSynchronizedResource`).
- `src/ui/`: Design tokens (`tokens.css`), typography (`fonts.css`), geometric `<HollyEmblem />`, and accessible UI primitives.
- `src/features/` & `src/app/`: Core screens (`Sign in`, `Family`, `Gifts Picked`, `Manage family`, `My Wishlist`, `Add or edit a gift`, `Relative's wishlist`) and URL routing.
- `supabase/migrations/`: Complete PostgreSQL schema (`app_private` schema, constraints, indexes, RLS), authenticated RPC API (`get_family`, `get_wishlist`, `get_my_picks`, `add_gift`, `update_gift`, `remove_gift`, `pick_gift`, `undo_pick`), private Realtime Broadcast triggers (`realtime.send`), and organizer `service_role` helpers (`admin_get_organizer_context`, `admin_list_family_members`, `admin_create_family_member`).
- `supabase/functions/manage-member/`: Organizer-authenticated Edge Function for creating family accounts and resetting passwords.

## Supabase Setup Checklist

1. **Migrations & database setup on `xjaucojgcuogzsjxtbds`:**
   - [`supabase/migrations/20261127000100_family_wishlist_init.sql`](supabase/migrations/20261127000100_family_wishlist_init.sql)
   - [`supabase/migrations/20261127000200_username_auth_and_organizer.sql`](supabase/migrations/20261127000200_username_auth_and_organizer.sql)
   - [`supabase/migrations/20261127000300_family_realtime_broadcast.sql`](supabase/migrations/20261127000300_family_realtime_broadcast.sql)
   - [`supabase/migrations/20261127000400_get_my_picks_rpc.sql`](supabase/migrations/20261127000400_get_my_picks_rpc.sql)
   - [`supabase/migrations/20261127000500_keep_alive_heartbeat.sql`](supabase/migrations/20261127000500_keep_alive_heartbeat.sql)
   - [`supabase/migrations/20261129000100_hidden_pick_bluff_and_three_picks.sql`](supabase/migrations/20261129000100_hidden_pick_bluff_and_three_picks.sql) (if applying incrementally in the Supabase SQL Editor, run [`supabase/apply-bluff-and-three-picks.sql`](supabase/apply-bluff-and-three-picks.sql) to finish dropping the old 1-pick constraint and installing `remove_gift`/`undo_pick`).
   - [`supabase/migrations/20261204000100_pick_bought_tracking.sql`](supabase/migrations/20261204000100_pick_bought_tracking.sql) (`bought_at` column and `set_pick_bought` RPC).

2. **Supabase Auth Settings for Persistent Username + Password Login:**
   - **Authentication -> Sign In / Providers -> Email**: Keep Email enabled and **Allow new users to sign up** disabled so public self-registration stays closed.
   - **Authentication -> Auth Hooks**: Disable the legacy **Send Email** hook (no email OTP codes are sent).
   - **Authentication -> Sessions**: Keep **Time-box user sessions** and **Inactivity timeout** set to `0` (disabled) and **Single session per user** off so relatives stay signed in persistently on their own browsers/devices.

3. **Adding or Resetting Family Members:**
   - Sign in as the family organizer (**Lance**) and open **Manage family** right from the **Family** header row (`/family/manage`).
   - Optionally batch-seed a new family via [`scripts/setup-roster.mjs`](scripts/setup-roster.mjs) or [`supabase/seed-roster.example.sql`](supabase/seed-roster.example.sql).

## Local Development & Verification

```bash
npm install
npm run dev
```

### UI Preview Mode (Development Only)

While developing without a live signed-in family session, `import.meta.env.DEV` exposes an interactive in-memory preview family (*The Rivera Family*, labeled `Sample preview`):

- `http://localhost:5185/?preview=signin`
- `http://localhost:5185/?preview=family`
- `http://localhost:5185/?preview=picks`
- `http://localhost:5185/?preview=manage-family`
- `http://localhost:5185/?preview=my-wishlist`
- `http://localhost:5185/?preview=add-gift`
- `http://localhost:5185/?preview=relative`
- `http://localhost:5185/?preview=family&splash=1` (previews the Christmas startup animation)

### Tests & Production Build

```bash
npm test
npm run typecheck
npm run build
```

## Deploying to Vercel

1. Import this GitHub repository in Vercel (Vite preset).
2. [`.env.production`](.env.production) already provides the public Supabase client URL and publishable key (`sb_publishable_*`) so Vercel builds work out of the box. To target a different Supabase project, override these in **Project Settings -> Environment Variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
3. [`vercel.json`](vercel.json) rewrites non-API routes to `/index.html` and schedules a twice-weekly Vercel Cron (`0 8 * * 1,4`) hitting [`/api/keep-alive`](api/keep-alive.ts), which queries `public.app_heartbeat` uncached so Supabase Free Tier stays awake. You can visit `/api/keep-alive` directly in a browser anytime to verify it returns HTTP `200` (`{ "ok": true, "status": "awake" }`).

## Android APK Setup & Phone Installation

Capacitor (`com.macorol.christmaswishlist`) points `server.url` at the live Vercel deployment (`https://secret-santa-gules-seven.vercel.app`) with an offline fallback screen ([`public/offline.html`](public/offline.html) via `server.errorPath`). Any web updates pushed to `main` and deployed on Vercel appear automatically in already-installed phone APKs without rebuilding or reinstalling; rebuilding the APK is only needed for native Android configuration or plugin changes.

Native adapters live in:
- [`capacitor.config.json`](capacitor.config.json)
- [`src/infrastructure/platform/lifecycle.ts`](src/infrastructure/platform/lifecycle.ts) (`@capacitor/app` `appStateChange`)
- [`src/infrastructure/platform/externalLinks.ts`](src/infrastructure/platform/externalLinks.ts) (`@capacitor/browser`)
- [`src/infrastructure/platform/nativeShell.ts`](src/infrastructure/platform/nativeShell.ts) (status bar style + Android back navigation)

### Building an Installable APK on Windows

Ensure `.env` holds your `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` before building `dist/`, then sync and build with Android Studio's JDK & SDK:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
npm run android:sync
.\android\gradlew.bat -p android assembleDebug
```

- Output APK: `android/app/build/outputs/apk/debug/app-debug.apk` (installable directly on Android phones via USB `adb install` or by transferring the `.apk` file to your phone).
- For production release signing, open [`android/`](android/) in Android Studio (**Build -> Generate Signed App Bundle / APK**) and keep `.keystore` / `.jks` files out of git.
