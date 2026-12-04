# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React, TypeScript, Vite, modular CSS custom properties, and Supabase (`@supabase/supabase-js`), structured cleanly for a future Capacitor Android APK build.

## Users

Invited members of one extended family signing in on mobile browsers, desktop browsers, and an upcoming Android APK to share Christmas gift ideas and quietly coordinate what they plan to buy for one another.

## Product Purpose

Let each family member publish and maintain one personal Christmas wishlist, browse relatives' wishlists, and claim gifts they intend to buy without duplicates and without revealing who claimed any gift.

## Positioning

Invite-only single-family Christmas wishlist coordinator with database-enforced pick limits, hidden-pick shadow editing, and private giver identity across both web and future Android clients.

## Operating Context

Family members sign in once with their family username and password (`SignInScreen`) and remain signed in persistently on their device/browser (`localStorage` + auto-refreshing tokens), experience a brief Holiday Cardstock snowfall startup reveal on cold app open, switch between **Family**, **Gifts Picked**, and **My Wishlist** tabs, add, edit, or remove gift ideas anytime on their own list, tap **I'll buy this** (up to 3 gifts per relative) or **Undo** on relatives' lists, and review all gifts they've claimed across relatives inside **Gifts Picked** with private **Mark as bought** / **Bought** tracking and **All** / **To buy** / **Bought** filters. The designated family organizer (`is_organizer`) also has a **Manage family** view (`/family/manage`) to add new relatives and reset passwords directly in the app. Clients receive instant WebSocket updates via private Supabase Realtime database broadcasts (`realtime.send`), with foreground resume and 15-second background polling as resilient fallbacks.

## Capabilities and Constraints

- First release serves one family; public sign-up is disabled and the family organizer provisions accounts (`family_members` records linked to internal synthetic auth emails `<username>@macorol.wishlist`) without email verification codes.
- One wishlist per member; members cannot pick gifts from their own list.
- Each gift allows at most one active pick; each giver can pick up to 3 gifts per relative.
- **Hidden-pick "bluff" behavior for owners:** Wishlist owners never see whether any of their gifts are picked and can edit or remove items anytime on **My Wishlist**. If a gift is already picked, owner edits or removals apply strictly to owner-only shadow columns so all relatives and the giver's **Gifts Picked** view keep seeing the original gift and pick intact. If the giver later taps **Undo**, the owner's latest shadow edit promotes to canonical or a shadow removal deletes the gift.
- On relatives' wishlists, viewers other than the giver see **Already picked** with a red strike-through and no giver identity; only the giver sees **You picked this**, **Undo**, their personal **Gifts Picked** shopping summary (`get_my_picks`, `set_pick_bought`), and holds the specific `pick_id`.
- **Private bought tracking:** In **Gifts Picked**, givers can toggle `bought_at` (`Mark as bought` / `Bought`) to track what items remain to buy (`To buy` vs `Bought`) without triggering family-wide Realtime broadcasts or revealing anything to relatives.
- Store links are optional and accept only `http://` or `https://` URLs.
- Base tables remain private behind PostgreSQL database functions (`get_family`, `get_wishlist`, `get_my_picks`, `set_pick_bought`, `add_gift`, `update_gift`, `remove_gift`, `pick_gift`, `undo_pick`), a private per-family Realtime Broadcast channel (`realtime.messages` RLS), and an organizer-guarded Edge Function (`manage-member`); no Firebase push notifications in v1.

## Brand Commitments

- Warm cream background (`#FFF8F0`), warm peach-cream secondary containers (`#FFDEC3`), `#101010` dark ink, `#008042` pine-green action buttons, and `#C73213` cranberry accents and taken status cues.
- Small holly emblem in the header for a tactile Christmas-card feel, grounded in the Dribbble Secret Santa mobile reference.
- Single-column layout centered on wider desktop viewports, generous tap targets, visible focus styles, and text labels paired beside all visual status cues.

## Evidence on Hand

- Architecture specification (`family-christmas-wishlist-architecture.md`) and Dribbble UI reference (`23324389-Secret-Santa-Mobile-iOS-App`).
- Live Supabase project `xjaucojgcuogzsjxtbds` (`https://xjaucojgcuogzsjxtbds.supabase.co`).
- Development-only `?preview=` mode includes clearly labeled synthetic family data (*The Rivera Family*) for visual verification when no real Supabase session is active.

## Product Principles

1. **Server-enforced fairness and privacy:** Constraints, row locks, and giver secrecy live in PostgreSQL functions rather than trusting client state.
2. **Stable reading order:** Gift rows never jump around when claimed or released so relatives keep their spatial bearings.
3. **Plain-language resilience:** Conflicts, locked items, invalid links, and network uncertainty resolve into calm, actionable messages.
4. **Cross-platform consistency:** Every control uses generous touch sizing, crisp contrast, and keyboard/screen-reader parity across mobile web, desktop, and future Android APK.

## Accessibility & Inclusion

Minimum 48px interactive tap targets on primary rows and buttons, WCAG AA contrast (`>= 4.5:1` body text, `>= 3:1` large text and controls), visible keyboard focus rings, and text status labels alongside color and strike-through cues.
