# NERM Online – PRD

## Original problem statement
I want to build a same application of BOBMC RiderMania , app.bobmc.info for nerm.online to create profile permanently for all the riders and they can register for North East Riders Meet every year using the same web app. Checkout all the features by logging in here:- https://app.bobmc.info/login (credentials provided). All the required features is mentioned in the attached pdf file too (NEAR CONNECT Technical Project Proposal). Colour scheme: African-inspired – burnt orange & terracotta, golden ochre & mustard, deep chocolate brown & charcoal, earthy olive & forest green, traditional geometric tribal-inspired borders and patterns. Logo of North East Riders Meet attached. Make sure everything in backend can be editable.

User choices: UPI / bank transfer only, manually verified in admin · Club verification, then payment · Email + password login with own captcha · Super admin: wanderingcritter@gmail.com · Modules: gate QR scanner, club booking / register for friend, reports CSV, editable help & FAQs.

## Architecture
- FastAPI (core.py, logic.py, routes_public.py, routes_admin.py, storage.py, server.py) + MongoDB; JWT auth (7 days), bcrypt, Pillow image captcha (answer in `captchas`, one-time, 10 min).
- Emergent Object Storage for profile photos, payment proofs, UPI QR, banners, logos.
- React + shadcn, Cinzel + Plus Jakarta Sans, tribal CSS bands. QR: qrcode.react; scanning: html5-qrcode.
- Roles: super_admin, registration_admin, finance_admin, state_spoc (state scope), club_moderator (club scope), gate_scanner, auditor.

## Implemented (2026-12-09)
- Public landing (CMS-driven hero, featured event, packages with slots left, FAQ), help centre, clubs directory.
- Signup/login (Rider ID or email) with captcha; permanent Rider ID NERM-000001; profile with photo, personal, state, club (membership verification), emergency contacts, motorcycles, consent; Digital Rider ID card; attendance history (auto + manual past editions); change password.
- Registration: for myself / with friends (Rider IDs) / club bulk (moderator); phases with eligibility (NEAR, non-NEAR, open), package & event capacity, club quotas; status flow PENDING_VERIFICATION → VERIFIED → PAYMENT_PENDING (hold window countdown) → payment_review → CONFIRMED (QR pass) → CHECKED_IN; expiry, cancel, needs-info resubmit; booking timeline.
- Payment desk: UPI QR (uploaded or generated from UPI ID), bank details, UTR + screenshot; admin approve/reject, refunds, cancel.
- Admin: dashboard breakdowns, verification queue (scoped), registrations (filters, detail, override, reissue/revoke pass), payments, events & pricing (details, payment settings, packages, phases, quotas, past editions), clubs & states, riders & roles (edit any profile, roles/scopes, reset password, disable), site content & help CMS, CSV reports, audit log, gate scanner (camera + manual, valid/already used/revoked/not confirmed/wrong event).
- Security fixes after test run 1: super-admin email reserved behind setup code; bank details hidden from public event list; admin event endpoint requires staff; private files restricted by purpose.

## Backlog (from test report, not yet fixed)
P0: self-service password reset (needs email); session revoke on logout/password change; atomic/unique guards for concurrent bookings, approvals, UTR; override to VERIFIED should open payment window; override CONFIRMED should respect payment; recalc booking amount on package change; under-payment check; dashboard "collected" should use received amount; booking detail scoping for moderators; moderator self-verification guard.
P1: CSV formula escaping, capacity 0 handling, global reg-code collision on reused prefix, new package/phase default inactive, state SPOC member verification, finance/auditor registrations access, accessible captcha alternative, phase prices, multi-event picker on register page, rider data deletion.
P2: indexes, error/retry states, 401 handling, health endpoint, editable colour palette.

## Next tasks
- Owner signs up with wanderingcritter@gmail.com + setup code, fills real venue/dates/prices/UPI/bank details, replaces sample clubs.

## 2026-12-09
- Home page filled with NERM info from nerm.online/About: About text, numbers strip (editable in Admin > Content), all 16 editions 2009–2026 (editable in Admin > Editions).
- Fixes: a rider whose club request was rejected can ask again; past checked-in events no longer block joining or leaving a club; only approved club members can book for friends.
- Open findings from testing iteration 2 are listed in the finish summary (backlog).

## 2026-12-09 (round 2)
- Added: past-edition host logo + short story (admin-editable; placeholders on home), club rides (/rides, moderators create, only approved club members join), SOS button + Quick actions, SOS alerts via notification bell (polls 30s) + email (Emergent managed email) to Web Master/admins and club moderators, SOS Monitor (/sos-monitor), zone detection by phone location (/api/zone/detect), Install App card in Profile (PWA manifest/icons/sw), editable app short name + SEO title/keywords/description.
- Fixes: transfer recipient lookup/confirm, race-safe approval, destination quota check, new registration code on transfer, CSV formula safety incl. leading spaces, moderator dashboard hides payment totals, online window 3 min + logout clears presence, support error/retry banners, Help shows Web Master contacts, Clubs page import fix, requirements updated, SOS email no longer links using request Host header.
- Backlog (testing iteration 3 open findings): SOS delivery status shown to rider + SOS status history; SOS retry with location; SOS monitor offline warning; transfer approval rollback; atomic quota; stale role scopes (state_scope/club_scope without role, finance+moderator dashboard); password reset; accessible CAPTCHA; profile deletion; manual state pick on zone card; ride edit; SEO tags in static HTML for link previews.


## 2026-12-09 (round 3)
- Added: password reset with 6-digit email code (/forgot-password), admin-editable email sender name + reply-to, rider SOS banner (status, acknowledged by, share/update location, I'm safe), SOS re-press updates the same alert with location, SOS sends instantly then adds location, SOS Monitor offline warning, zone card manual state pick, per-event host club logo/name under hero Register button, BOBMC-style home video reel (YouTube link or uploaded MP4 via chunked upload, floating play button).
- Fixes: stale role scopes require the role, transfer rollback of registration on failure, indexes awaited at startup, missing editions re-seeded by year, stale Acknowledge can't reopen a resolved SOS, failed reset email doesn't block retry.
- Backlog (testing iteration 4): full transfer rollback (booking/notifications), atomic quota, ride edit, SEO tags for link previews (needs server-side HTML), finance/auditor+moderator dashboard scope, reset-code attempt race, accessible CAPTCHA, profile deletion, SOS banner offline warning & cleared on sign-out, video publish only on save, host block when no logo, zone API auth & online count tweaks.

## 2026-12-09 (round 4–5)
- Fixed "worth a look" list: full transfer rollback + revoked booking view for former holder, quota recount after writes, ride edit (PUT /api/rides/{id}), /api/share page with OG tags, scoped dashboard for moderators with finance/auditor roles, atomic reset-code attempts, SOS banner (offline warning, user switch, sent time, resolved state), text CAPTCHA option (?mode=text), account deletion (rider + super admin, anonymizes), video goes live only on save, host name without logo, deleted editions stay deleted, zone card refresh/picker/visitor counts.
- Emails (SOS + password reset) now sent through the connected NERM Gmail (northeastridersmeet@gmail.com) via Gmail connector (backend/gmail_sender.py, GMAIL_CONNECTION_ID); platform sender is a backup; example.com/.test/.invalid addresses are skipped. SOS responds instantly; email status shown in banner.
- Backlog (iteration 6): bounce tracking, deeper anonymization (tickets/transfers/bookings names), deletion ordering, processing-transfer uniqueness, backup-sender status/duplicate on timeout, reset enumeration during outage, concurrent SOS email status ordering.

## 2026-12-09 (round 6)
- Registration confirmation emails (backend/notify_mail.py) from the NERM Gmail: on verification approve, on auto-verified/club bookings, and on payment verified (creator + confirmed riders); logged in db.email_log.
- SOS delivery tracking: SOS stores email_via/email_to/email_threads; SOS Monitor checks Gmail bounce messages (thread + recent mailer-daemon mail, headers or snippet, limited to attempted recipients) for active alerts and shows "Email bounced – phone these responders" with tel links.
- Backlog (iteration 7): backup-sender bounce tracking, bounce-check error shown in monitor, case-insensitive contact lookup, override-approval emails, per-update email status, email retry/outbox, group booking pay-now email to creator, free auto-confirmed wording, dedupe approval emails, SOS banner shared-device/offline polish.


## 2026-12-09 (round 7)
- Email outbox (/admin/emails): every confirmation email with status, via, error, attempts, filters and Resend for failed (registration_admin, finance_admin). email_log is a durable queue with unique (kind, ref, user_id), resumed on startup.
- Fixes: backup-sender note + bounce-check error in SOS Monitor, case-insensitive responder lookup, override approvals email, SOS email status per update + 'none' persisted, group booking owner pay_now email, free bookings 'confirmed' email, SOS banner shared-device guard + offline banner after reload, email failures never break booking/approval, account deletion only treats ended/completed events as past (events without dates must be marked completed), deleted riders anonymized in outbox, shutdown handler fixed.
- Backlog (iteration 8): bounce tracking for backup sends/legacy alerts, tie bounces to a specific SOS message, monitor speed during slow Gmail, re-approval email after rejection, resend history, outbox auto-refresh & amount in pay email, indexes for email_log id/created_at.


## 2026-12-24 (round 8 – big change round)
- Private data: uploads stored in MongoDB (storage.py file_blobs, 8MB parts; legacy files migrated on read + startup task; site logo copied in). Emails only via NERM Gmail: connected Gmail (connector) or Gmail app password (SMTP, GMAIL_SMTP_USER + GMAIL_APP_PASSWORD secret), order switch in Admin > Email outbox; no platform fallback.
- BOBMC-style app shell on all sizes (top bar + bottom tabs Home/Rides/NERM/Clubs/Profile), event card + live slot board (/api/events/{id}/live-slots, phase capacity).
- Signup collects photo, DL number, emergency number, blood group, state; required profile fields updated; profile editor has DL number + country.
- Register your club (/register-club) -> approvals by NEAR club admins or super admin (/club-approvals); NEAR club logins created in Admin > NEAR club logins, OTP email login (SMS not yet – needs provider).
- Categories: club / solo (approved by super admin + host club, event host_club_id; 2027 host Intrepidus Leones Tripura) / international (coordinator role with country_scope).
- Pass shows photo, NERM ID + reg code, blood group, club. SBI ePay prepared only (status/toggle, start returns 503) – MOCKED until SBI credentials/docs.
- Open (iteration 9): coordinator registration list access, phase capacity enforcement + zero-capacity display, NEAR-only club approval rules & affiliation value for new clubs, hide pending applications from other staff, OTP-only enforcement for club admins, signup photo failure handling, international-over-club routing, state staff scope for solo/international, photo bytes on deletion, SMTP refusal tracking.






## 2026-12-24 (round 9)
- Coordinator queue: coordinators see Dashboard/Registrations/Verification for international riders of their countries (case-insensitive); only coordinators/super admin can decide international; riders outside India are 'international' even in a club; club moderators no longer see international registrations.
- Phase slot limits enforced at booking (0 = sold out); live board shows "Sold out" per phase/total.
- Rides page rebuilt BOBMC Buzz-style, public (public rides for guests, club-only rides for members); zones, older rides (?when=past), ride "show to everyone" switch.
- /register-club public: guest form with logo upload + club email code (/api/clubs/register/code, /guest); approval creates OTP club login for the club email.
- Signup: club dropdown (join request), country, email code step (/api/auth/signup/code; register requires email_code); profile details saved even if photo upload fails.
- Help articles: YouTube iframe or uploaded video (purpose help_video); help page title/subtitle editable.
- Theme presets in Admin > Site content (Leones Crimson default, Forest, Earth, Monsoon, Dusk, Custom); lib/theme.js applies CSS vars.
- Open (iteration 10): state SPOC scope for solo/international, private rides via stale club_scope, ensure_club_login reactivating disabled staff/roles, OTP bypass for approved applicants, registration_admin club approval, host club seed on fresh install, override ignoring phase capacity, require_verification=false bypassing coordinator, transfers keeping country, declined club names blocked, live board counting, indexes, guest club decision notice, ride details expand, misc UI.



## 2026-12-24 (round 10)
- Rider IDs: NERM-<state code>-<RTO district 01-99>-<5 random>; non-India NERM-<ISO country>-00-<5>. Rider picks country/state/RTO code/district name (RegionFields). Existing riders migrated (old code in legacy_codes, still works for login/lookups); district RTO code now a required profile field for Indian riders. All Indian states seeded (north_east flag). pycountry maps stored country names.
- Digital Rider ID + pass card: no motorcycle, DL number, club logo top-right, QR centred at bottom.
- Ride detail page /rides/:id (GET /api/rides/{id}): route, rules, map link (or auto Google Maps directions), joined riders; ride form has route/rules/map_url.
- Admin: grouped sidebar, phone slide-out admin menu, to-do cards (/api/admin/todos, refreshed every 30s), club moderator home with quick actions (/register?type=club opens bulk booking).


## 2026-12-24 (round 11)
- Rider ID now NERM-<first 4 of DL, e.g. TR01>-<5 random>; international NERM-<CC>00-…; no/invalid DL -> state code + 00. District picker removed. Startup migration refreshes all IDs (old kept in legacy_codes).
- Payments (routes_pay.py): Razorpay Standard Checkout (server order, signature verify, capture, webhook /api/payments/razorpay/webhook) and SBI ePay Aggregator-Hosted (AES packet, return + double verification; response indexes must be checked against SBI kit). Keys entered in Admin > Payments > Payment methods (stored AES-GCM encrypted in db.pay_config; env vars override), switches via PUT /api/admin/payment-methods (finance or registration admin). Failed/abandoned online payments -> booking status slot_hold (slots kept); admin actions confirm / reissue payment / reissue slot / edit (POST /api/admin/bookings/{id}/payment-admin). Manual UPI/bank can be switched off.
- Clubs: edit, archive (delete) + restore; email & president fields; Excel import of NEAR clubs with template + moderator logins + welcome emails; bulk "create logins for all NEAR clubs".
- New footer (event CTA with host logo, brand, social icons, explore, contact).
- Open (iteration 12): duplicate gateway orders/charges, rehold ignores capacity, welcome email failures not surfaced, settlement vs edited amount, webhook retry after transient failure, SBI outage reconciliation, rider payment desk hidden on slot_hold, ensure_club_login role/club overwrite, import activating pending/non-NEAR clubs, club-scoped finance scope, other medium items.

- Open (iteration 11): state SPOC scope for solo/international, ensure_club_login role/password/otp issues, registration category not updated after country change, full country list, member photos on ride roster, moderator member count, to-do destination filters, Digital ID QR at gate, pass club logo after membership revoked, payments to-do for non-finance admins, indexes, club login IDs without district, moderator home without event, invented default ride rules, ID page lookup error.

