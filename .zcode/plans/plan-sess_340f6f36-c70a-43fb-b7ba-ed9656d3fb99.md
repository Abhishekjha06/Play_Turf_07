# Redesign "Host Open Game" → interactive bottom-sheet wizard (with logic fixes)

## Context

The Host Open Game dialog (`components/src/pages/OpenGames.tsx:927-1112`) is a single static form with cosmetic "Step 1/2/3" labels — everything is visible at once, all inputs are plain selects/number fields, and several logic bugs exist: state never resets between opens, there is no past date/time validation, the fee defaults to a hardcoded ₹1000 ignoring the venue's real `price_per_hour`, and the even-slots rule only surfaces as an error toast after submit. Goal: rebuild it as an interactive 3-step bottom-sheet wizard (user chose this layout) using tappable chips with live feedback, and fix the logic issues.

## File to modify

`C:\M_Turf\Play_Turf_07\components\src\pages\OpenGames.tsx` only (no API/SQL/other pages). All patterns reused from this same codebase.

## Sheet shell (replaces centered modal, lines ~928-1112)

Copy the Join-drawer pattern from the same file (lines 538-576):
- Backdrop: `fixed inset-0 z-[45] bg-black/70 backdrop-blur-sm`, opacity 0→1→0 (keeps the dark-scrim fix).
- Sheet: `motion.div` spring slide-up (`y:"100%"→0, x:"-50%"`), `fixed bottom-0 left-1/2 z-50 w-full max-w-[480px] bg-card rounded-t-[2rem] border-t border-border p-5`, safe-area bottom padding, `max-h-[92dvh]` flex column: header → step rail → scrollable step body → footer.
- Header: same title + X close as other modals.

## New state

- `hostStep` (1|2|3), `hostDir` (+1/-1 for slide direction), `hostAmountTouched` (ref).
- Reset effect on `hostModalOpen === true`: sport `"Cricket"`, venue = first turf id, date = `getLocalDateString()` (existing helper, lines 58-64), time `"19:00"`, duration 1, slots 10, amount = `turf.price_per_hour × duration` (fallback 1000), private false, step 1. Fixes the stale-state bug.

## Step rail

3 pills with connectors — done: `CheckCircle` + `text-primary`; active: `bg-primary text-primary-foreground`; upcoming: `bg-panel text-muted-foreground`. Labels: Details / Schedule / Cost. Completed steps clickable to go back.

## Step 1 — Game Details

- Sport chips: exact filter-chip pattern from lines 413-417 (selected: `bg-primary ... shadow-neon`).
- Venue cards: tappable list of `turfs` showing name, city, `₹{price_per_hour}/hr` badge; selected state `border-primary text-primary bg-primary/5` (tile pattern from lines 608-631); scrollable `max-h`. Selecting a venue re-prefills the fee (step 3) when the user hasn't manually edited it.

## Step 2 — Schedule

- Date chips: next 7 days, horizontal scroll — "Today"/"Tomorrow"/weekday + date sublabel; writes local `YYYY-MM-DD` into `hostDate`. Kills the past-date bug by construction.
- Time preset chips (`06:00…08:00`, `17:00…21:00`, grid) + native `<input type="time">` fallback; when date = today, chips/input times earlier than now are disabled (`disabled:opacity-40` + toast if forced).
- Duration chips 1/2/3/4 hrs (idiom from `BookingDateSelect.tsx:355-387`).
- Next validates: date+time in the future → else `toast.error` + inline hint.

## Step 3 — Cost & Privacy

- Slots chips: even numbers 2-24 (grid) — enforces the even rule in the UI instead of an error toast.
- Fee input (min 100) auto-prefilled `price_per_hour × duration`; manual edit sets the touched flag; "Venue rate ₹X/hr" hint.
- Live split callout (existing style, line 1074): `₹{round(amount/slots)} / slot` + subline `{slots} × ₹{perSlot}`.
- Privacy: two tappable tiles with Globe/Lock icons — Public (Instant Join) / Private (Host Approval).
- Compact summary card (bg-panel-2) with venue, date+time, duration, per-slot price.
- Footer: Back (secondary style) + Publish (`bg-gradient-neon ... shadow-neon pressable`, spinner while `hosting`, disabled when invalid).

## Submit logic (kept, refactored)

`handleHostSubmit` (lines 320-379) keeps its auth gate, `api.hostOpenGame` call, notifications, success redirect to `/booking/:id`; triggered by Publish `onClick`. Per-step `canProceed(step)` helper gates Next/Publish. `AnimatePresence mode="wait"` with directional slide (pattern from `Booking.tsx:651`).

Icons to add to imports: `Globe, Check, ChevronLeft, MapPin`.

## Verification

Dev server HMR at 192.168.0.105:3030, then browser-test: open `/open-games` → Host Game → sheet slides up with step rail → walk all 3 steps (venue badges + fee prefill, Today disables past-time chips, even-only slots, correct split math) → Publish → success toast + receipt redirect → close & reopen confirms state reset → screenshots of each step, backdrop dark and full-coverage.