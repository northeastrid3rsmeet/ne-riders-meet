import asyncio
import json
import logging
import os
from contextlib import suppress
from pathlib import Path

import httpx

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.middleware.cors import CORSMiddleware

from core import client, db, new_id, now_iso, refresh_rider_code
from routes_admin import router as admin_router
from routes_chat import ensure_chat_indexes, hub as chat_hub, router as chat_router
from routes_community import router as community_router
from routes_extras import router as extras_router
from routes_gallery import router as gallery_router, seed_gallery
from routes_nerm2 import router as nerm2_router
from routes_pay import router as pay_router
from routes_downloads import router as downloads_router
from routes_github import router as github_router
from routes_store import router as store_router
from notify_mail import resume_queued
from storage import APP_NAME, get_object, migrate_blobs_to_disk
from routes_public import router as public_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

INDEXES: dict[str, list[IndexModel]] = {
    "pay_orders": [IndexModel([("order_id", ASCENDING), ("provider", ASCENDING)], name="order_provider", unique=True),
                   IndexModel([("booking_id", ASCENDING)], name="booking")],
    "pay_events": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "users": [IndexModel([("id", ASCENDING)], name="id", unique=True),
              IndexModel([("email", ASCENDING)], name="email", unique=True),
              IndexModel([("rider_code", ASCENDING)], name="rider_code", unique=True),
              IndexModel([("legacy_codes", ASCENDING)], name="legacy_codes"),
              IndexModel([("club_id", ASCENDING), ("club_status", ASCENDING)], name="club_status"),
              IndexModel([("last_seen_at", DESCENDING)], name="last_seen"),
              IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "registrations": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                      IndexModel([("code", ASCENDING)], name="code", unique=True),
                      IndexModel([("pass_token", ASCENDING)], name="pass_token", unique=True, sparse=True),
                      IndexModel([("active_key", ASCENDING)], name="active_key", unique=True, sparse=True),
                      IndexModel([("event_id", ASCENDING), ("status", ASCENDING)], name="event_status"),
                      IndexModel([("event_id", ASCENDING), ("rider_id", ASCENDING)], name="event_rider"),
                      IndexModel([("booking_id", ASCENDING)], name="booking"),
                      IndexModel([("rider_id", ASCENDING)], name="rider")],
    "bookings": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("ref", ASCENDING)], name="ref", unique=True),
                 IndexModel([("event_id", ASCENDING), ("status", ASCENDING)], name="event_status"),
                 IndexModel([("created_by", ASCENDING)], name="created_by"),
                 IndexModel([("rider_ids", ASCENDING)], name="rider_ids"),
                 IndexModel([("payment.utr", ASCENDING)], name="utr_unique", unique=True,
                            partialFilterExpression={"payment.utr": {"$type": "string"}}),
                 IndexModel([("status", ASCENDING), ("payment_deadline", ASCENDING)], name="deadline")],
    "events": [IndexModel([("id", ASCENDING)], name="id", unique=True),
               IndexModel([("code", ASCENDING)], name="code", unique=True)],
    "packages": [IndexModel([("event_id", ASCENDING)], name="event")],
    "phases": [IndexModel([("event_id", ASCENDING)], name="event")],
    "quotas": [IndexModel([("event_id", ASCENDING), ("club_id", ASCENDING)], name="event_club", unique=True)],
    "clubs": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("state_id", ASCENDING)], name="state")],
    "states": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "files": [IndexModel([("storage_path", ASCENDING)], name="path", unique=True)],
    "captchas": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "audit_logs": [IndexModel([("occurred_at", DESCENDING)], name="occurred"),
                   IndexModel([("entity_id", ASCENDING)], name="entity")],
    "gate_scans": [IndexModel([("event_id", ASCENDING), ("scanned_at", DESCENDING)], name="event_time")],
    "help_articles": [IndexModel([("slug", ASCENDING)], name="slug", unique=True)],
    "counters": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "tickets": [IndexModel([("user_id", ASCENDING), ("updated_at", DESCENDING)], name="user_time")],
    "transfers": [IndexModel([("registration_id", ASCENDING), ("status", ASCENDING)], name="reg_status"),
                  IndexModel([("registration_id", ASCENDING)], name="one_pending", unique=True,
                             partialFilterExpression={"status": "pending"})],
    "login_otps": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "password_resets": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "email_log": [IndexModel([("kind", ASCENDING), ("ref", ASCENDING), ("user_id", ASCENDING)], name="once", unique=True),
                  IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="status_time")],
    "support_contacts": [IndexModel([("email", ASCENDING)], name="email")],
    "video_chunks": [IndexModel([("upload_id", ASCENDING), ("index", ASCENDING)], name="chunk", unique=True)],
    "rides": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("ride_date", ASCENDING)], name="date")],
    "sos": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("created_at", DESCENDING)], name="time"),
            IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_time")],
    "notifications": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_time")],
    "editions": [IndexModel([("year", DESCENDING)], name="year")],
    "store_products": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "store_orders": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("ref", ASCENDING)], name="ref", unique=True),
                     IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_time"),
                     IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="status_time")],
}

LOGO = "/nerm-logo.png"
IDENTITY_DEFAULT = {
    "identity_badge": "Core Identity",
    "identity_title": "The brands behind the movement",
    "identity_text": "North East Riders Meet is powered by a strong event identity, a wider alliance vision, and a host club rooted in rider culture and community.",
    "identity_brands": json.dumps([
        {"name": "North East Riders Meet", "role": "Event identity", "description": "The annual gathering of riders and clubs from across the North East.", "logo": ""},
        {"name": "NEAR", "role": "Wider alliance vision", "description": "The alliance of riding clubs across the North Eastern states.", "logo": ""},
        {"name": "Host Club", "role": "Rooted in rider culture", "description": "The host club that brings the meet to life every year.", "logo": ""},
    ], ensure_ascii=False),
}
HERO_DEFAULT = {
    "hero_eyebrow": "",
    "hero_cta_primary_guest": "Register Now",
    "hero_cta_primary_member": "Register for NERM {year}",
    "hero_cta_secondary": "Registration details",
    "hero_event_line": "",
    "hero_logo_url": "",
    "event_badge_open": "Registration open",
    "event_badge_closed": "Registration closed",
    "event_cta_member": "Register now",
    "event_cta_guest": "Create profile & register",
    "register_buttons_open": True,
}
SHOWROOM_DEFAULT = {
    "showroom_meet_image": "",
    "showroom_ride_image": "",
    "showroom_pack_image": "",
    "showroom_pass_image": "",
}
LIVE_CHAT_DEFAULT = {
    "live_chat_enabled": True,
    "live_chat_title": "Chat with Hilik",
    "live_chat_image": "",
    "live_chat_greeting": "",
}
FEE_DEFAULT = {
    "register_fee_show": True,
    "register_fee_eyebrow": "Registration fee",
    "register_fee_title": "What your {total} covers",
    "register_fee_badge": "Per rider · 3 days",
    "register_fee_reg_show": True,
    "register_fee_reg_label": "Registration",
    "register_fee_reg_amount": "5,500",
    "register_fee_reg_desc": "Event registration fee per rider.",
    "register_fee_coupon_show": True,
    "register_fee_coupon_label": "Food & Beverages coupon",
    "register_fee_coupon_amount": "1,500",
    "register_fee_coupon_desc": "Redeemable on Food & Beverages for 3 days.",
    "register_fee_total_label": "Total",
    "register_fee_total_desc": "Registration + F&B coupon.",
    "register_fee_note": "Food & Beverages QR band will be shipped to your club address in advance.",
}
NE_STATES = [("AS", "Assam"), ("AR", "Arunachal Pradesh"), ("MN", "Manipur"), ("ML", "Meghalaya"), ("MZ", "Mizoram"),
             ("NL", "Nagaland"), ("SK", "Sikkim"), ("TR", "Tripura"), ("OT", "Outside North East")]

HELP = [
    ("how-to-register", "How to register for NERM", "Registration", True,
     "Create your permanent rider profile once, then register for every NERM edition with a few taps.",
     "1. Sign up and complete your rider profile: personal details, blood group, state, club, at least one emergency contact and one motorcycle.\n2. Open Register from the menu and pick who the booking is for: For myself, With friends (using their NERM Rider IDs) or Club booking (moderators only).\n3. Choose an accommodation / category for every rider and accept the event rules.\n4. Your club moderator or state SPOC verifies each rider. Once everyone is verified the payment window opens.\n5. Pay by UPI or bank transfer and submit the UTR with a screenshot. After the NERM team verifies it, your QR pass appears under My NERM."),
    ("paying-by-upi", "Paying by UPI or bank transfer", "Payment", True,
     "Scan the QR or transfer to the bank account, then submit the UTR and a screenshot.",
     "When your booking shows 'Awaiting payment', open it to see the UPI QR, UPI ID and bank details.\n\nPay the exact amount shown. Then enter the 12-digit UTR / transaction reference and upload a screenshot of the successful payment.\n\nYour booking moves to 'Payment under review'. The NERM finance team checks it against the bank statement and confirms it. If something does not match, the proof is rejected with a reason and you can submit again while the payment window is open."),
    ("booking-statuses", "What each booking status means", "Booking", True,
     "Awaiting verification, awaiting payment, payment under review, confirmed and more.",
     "Awaiting verification – club moderator / state SPOC is checking the riders.\nAwaiting payment – everyone is verified; pay before the countdown ends.\nPayment under review – your UTR and screenshot are being checked.\nConfirmed – done! Your QR pass is in My NERM.\nExpired – the payment window ended and the slots were released. Book again.\nCancelled / Rejected – the booking or rider was not accepted. See the remarks.\nRefund pending / Refunded – the finance team is processing or has recorded your refund."),
    ("your-pass", "Where is my pass?", "Pass", True,
     "Your QR pass lives in the app under Profile → My NERM.",
     "No email is needed – once your booking is confirmed, open Profile → My NERM to see your QR pass. Show it at the gate. Each pass can be checked in only once. If you lose access, contact the NERM team to reissue the pass; the old QR stops working."),
    ("register-friends", "Registering friends or your club", "Booking", True,
     "Book for friends using their Rider IDs; moderators can book a whole club block.",
     "Every rider must have their own NERM profile. Ask your friends for their NERM Rider ID (it looks like NERM-000123). Choose 'With friends' and add their IDs.\n\nClub moderators can choose 'Club booking' and select verified club members. Club bookings are treated as vouched by the moderator."),
]


ABOUT_TEXT = ("North East Riders Meet is an event hosted by the Royal Enfield motorcycle riding community from the North Eastern states of India. "
              "While the event is primarily meant as a meet of Royal Enfield clubs and riders from the North East, it is also open to Royal Enfield riders from other parts of the country.\n\n"
              "The event is usually held for 3 to 5 days during October, November or December, bringing together riders, clubs, stories, machines and a culture of brotherhood that continues to grow each year.\n\n"
              "What began in 2009 at Kaziranga with 20 bikers has grown into one of the most recognisable riding gatherings in the region – shaped by friendship, hosting pride, travel spirit and a shared love for the open road.")
NERM_EDITIONS = [
    (2009, "Kaziranga, Assam", "Assam Rhino Club", "20 bikers attended the first edition."),
    (2010, "Mechuka, Arunachal Pradesh", "Arunachal Pradesh Bullet Club (ABC)", "Expanded the regional footprint."),
    (2011, "Sohra (Cherrapunjee), Meghalaya", "RERAM", "November 2011 · 183 riders"),
    (2012, "Kohima, Nagaland", "Nagaland Motorcycling Club (NMC)", "December 2012 · 197 participants"),
    (2013, "Champhai, Mizoram", "Aizawl Thunders Bullet Club", "21–25 October 2013 · 400 participants"),
    (2014, "Manipur", "Royal Riders Manipur", "5–7 November 2014 · 600 participants"),
    (2015, "Nellie, Assam", "Bulls of Assam Motorcycling Club", "27–29 November 2015 · around 650 riders"),
    (2016, "Pongtung, Meghalaya", "RERAM Strombringers", "10–12 November 2016 · 926 participants"),
    (2017, "Rengging near Pasighat, Arunachal Pradesh", "Arunachal Bullet Club with The Gliding Piranhas, 30 Degrees North and Royal Siang Riders", "10–12 November 2017"),
    (2018, "Ravangla Village, South Sikkim", "Open Road Wanderers MC, Sikkim", "26–28 October 2018"),
    (2019, "Vanzau Chalfilh, Mizoram", "Aizawl Thunders", "26–28 November 2019 · 1500+ participants"),
    (2022, "Near Dimapur, Nagaland", "Nagaland Motorcycling Club", "1746 participants"),
    (2023, "Assam", "Black Hurricanes MC", "1–3 December 2023"),
    (2024, "Tura, Meghalaya", "NH51 Rebels", "3500+ riders"),
    (2025, "Aalo, Arunachal Pradesh", "30° North", "3500+ riders"),
    (2026, "Sikkim", "Open Road Wanderers, Sikkim", "16th edition – a new Himalayan chapter"),
]


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


async def seed() -> None:
    if not await db.settings.find_one({"id": "site"}):
        await db.settings.insert_one({
            "id": "site", "site_name": "North East Riders Meet", "tagline": "When we meet, we Grow",
            "hero_title": "One rider. One identity. One brotherhood.",
            "hero_subtitle": "Create your permanent NERM rider profile once and register for the North East Riders Meet every year.",
            "about_title": "About NERM",
            "about_text": "[Add a short description of the North East Riders Meet from the admin panel → Site content.]",
            "about_image_path": "",
            "contact_email": "", "contact_phone": "", "whatsapp": "", "facebook": "", "instagram": "", "youtube": "",
            "logo_url": LOGO, "footer_text": "North East Riders Meet · nerm.app", "announcement": "",
            "privacy_notice": "Your details are collected only to register you for NERM, verify your club affiliation, contact you about the event and for rider safety. They are visible to the NERM organising team, your club moderator and your state SPOC. You can ask the NERM team to correct or delete your data.",
            "steps_title": "From profile to gate in five steps",
            "steps_text": "Create your permanent profile | One NERM Rider ID for life – your details, bikes, club and emergency contacts.\nRegister every year | Book for yourself, with friends, or as a club block in a few taps.\nClub verification | Your club moderator or state SPOC vouches for you.\nPay by UPI / bank | Submit your UTR and screenshot – the team verifies it.\nGet your QR pass | Show it at the gate. One scan, one entry.",
            "join_card_title": "Ride with your club",
            "join_card_text": "Sign in to join club rides, see who's online and send an SOS if you're in trouble on the road.",
            "faq_title": "Common questions",
            "footer_cta_title": "", "footer_cta_subtitle": "", "footer_cta_button": "Register now",
            "extra_countries": "NP | Nepal\nBT | Bhutan",
            "identity_badge": IDENTITY_DEFAULT["identity_badge"],
            "identity_title": IDENTITY_DEFAULT["identity_title"],
            "identity_text": IDENTITY_DEFAULT["identity_text"],
            "identity_brands": IDENTITY_DEFAULT["identity_brands"], **HERO_DEFAULT, **SHOWROOM_DEFAULT, **FEE_DEFAULT, **LIVE_CHAT_DEFAULT})
    existing = await db.settings.find_one({"id": "site"}, {"_id": 0}) or {}
    missing_defaults = {k: v for k, v in {**IDENTITY_DEFAULT, **HERO_DEFAULT, **SHOWROOM_DEFAULT, **FEE_DEFAULT, **LIVE_CHAT_DEFAULT}.items() if k not in existing}
    if existing and missing_defaults:
        await db.settings.update_one({"id": "site"}, {"$set": missing_defaults})
    if not await db.states.count_documents({}):
        await db.states.insert_many([{"id": new_id(), "code": c, "name": n} for c, n in NE_STATES])
    if not await db.events.count_documents({}):
        eid = new_id()
        await db.events.insert_one({
            "id": eid, "code": "NERM27", "title": "North East Riders Meet 2027", "edition_year": 2027,
            "tagline": "When we meet, we Grow", "description": "[Event description – edit in Admin → Events]",
            "venue": "[Venue to be announced]", "start_date": "", "end_date": "", "status": "open", "capacity": 1000,
            "hold_hours": 48, "reg_prefix": "NERM27", "require_verification": True, "max_riders_per_booking": 5,
            "club_booking_max": 60, "upi_id": "[your-upi-id@bank]", "payee_name": "[Payee name]",
            "bank_name": "[Bank name]", "account_name": "[Account holder]", "account_number": "[Account number]",
            "ifsc": "[IFSC]", "branch": "[Branch]", "upi_qr_path": "", "banner_path": "",
            "payment_instructions": "Pay the exact amount and keep the UTR / transaction reference.",
            "rules_text": "[Event rules – edit in Admin → Events]", "refund_policy": "[Refund policy – edit in Admin → Events]",
            "privacy_version": "NERM-2027-v1", "pass_instructions": "Show this QR at the venue gate. One entry per pass.",
            "created_at": now_iso()})
        await db.packages.insert_many([
            {"id": new_id(), "event_id": eid, "name": "Rider – Bring your own tent", "description": "[Sample – edit price and details]", "price": 1500, "capacity": 400, "active": True, "sort": 1},
            {"id": new_id(), "event_id": eid, "name": "Rider – Shared tent", "description": "[Sample – edit price and details]", "price": 2500, "capacity": 300, "active": True, "sort": 2},
            {"id": new_id(), "event_id": eid, "name": "Pillion", "description": "[Sample – edit price and details]", "price": 1200, "capacity": 300, "active": True, "sort": 3}])
        await db.phases.insert_many([
            {"id": new_id(), "event_id": eid, "name": "Phase 1 – NEAR clubs", "eligibility": "near_club", "priority": 1, "active": True, "opens_at": "", "closes_at": ""},
            {"id": new_id(), "event_id": eid, "name": "Phase 2 – Non-NEAR North East clubs", "eligibility": "non_near_club", "priority": 2, "active": True, "opens_at": "", "closes_at": ""},
            {"id": new_id(), "event_id": eid, "name": "Phase 3 – Open", "eligibility": "open", "priority": 3, "active": True, "opens_at": "", "closes_at": ""}])
        await db.settings.update_one({"id": "site"}, {"$set": {"featured_event_id": eid}})
    if not await db.clubs.count_documents({}):
        st = {s["code"]: s["id"] for s in await db.states.find({}, {"_id": 0}).to_list(50)}
        await db.clubs.insert_many([
            {"id": new_id(), "code": "SAMPLE-AS", "name": "[Sample] Assam NEAR Club", "state_id": st["AS"], "club_type": "NEAR", "status": "active", "city": "", "description": "Sample club – rename or replace in Admin → Clubs", "created_at": now_iso()},
            {"id": new_id(), "code": "SAMPLE-ML", "name": "[Sample] Meghalaya NEAR Club", "state_id": st["ML"], "club_type": "NEAR", "status": "active", "city": "", "description": "Sample club – rename or replace in Admin → Clubs", "created_at": now_iso()},
            {"id": new_id(), "code": "SAMPLE-TR", "name": "[Sample] Tripura Non-NEAR Club", "state_id": st["TR"], "club_type": "NON_NEAR", "status": "active", "city": "", "description": "Sample club – rename or replace in Admin → Clubs", "created_at": now_iso()}])
    if not await db.help_articles.count_documents({}):
        await db.help_articles.insert_many([{"id": new_id(), "slug": s, "title": t, "category": c, "is_faq": f,
                                             "summary": sm, "body": b, "sort": i, "published": True}
                                            for i, (s, t, c, f, sm, b) in enumerate(HELP)])
    if not await db.support_contacts.count_documents({}):
        await db.support_contacts.insert_many(
            [{"id": new_id(), "kind": "webmaster", "title": "Web Master Support", "name": "[Web master name]", "phone": "", "whatsapp": "", "email": "", "hours": "", "sort": 0, "active": True}] +
            [{"id": new_id(), "kind": "zone", "title": f"{s['name']} zone support", "state_id": s["id"], "name": "[Zone SPOC name]", "phone": "", "whatsapp": "", "email": "", "sort": i + 1, "active": True}
             for i, s in enumerate(await db.states.find({"code": {"$ne": "OT"}}, {"_id": 0}).to_list(20))])
    await db.registrations.update_many({"active_key": {"$exists": False}, "status": {"$in": ["PENDING_VERIFICATION", "NEEDS_INFORMATION", "VERIFIED", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN"]}},
                                       [{"$set": {"active_key": {"$concat": ["$event_id", ":", "$rider_id"]}}}])
    have = {e["year"] for e in await db.editions.find({}, {"_id": 0, "year": 1}).to_list(200)}
    have |= set((await db.settings.find_one({"id": "site"}, {"_id": 0, "removed_edition_years": 1}) or {}).get("removed_edition_years") or [])
    missing = [{"id": new_id(), "year": y, "edition": n, "venue": v, "host_club": h, "notes": t}
               for n, (y, v, h, t) in enumerate(NERM_EDITIONS, 1) if y not in have]
    if missing:
        await db.editions.insert_many(missing)
    await db.settings.update_one({"id": "site", "stats_text": {"$exists": False}}, {"$set": {
        "stats_text": "16 | Editions through 2026\n3500+ | Recent peak participation\n8 | North Eastern states\nPan-India | Rider brotherhood"}})
    s = await db.settings.find_one({"id": "site"}, {"_id": 0, "about_text": 1})
    if s and (s.get("about_text") or "").startswith("["):
        await db.settings.update_one({"id": "site"}, {"$set": {"about_title": "A legacy of roads, riders and brotherhood", "about_text": ABOUT_TEXT,
                                                               "stats_text": "16 | Editions through 2026\n3500+ | Recent peak participation\n8 | North Eastern states\nPan-India | Rider brotherhood"}})


app = FastAPI()
app.include_router(public_router)
app.include_router(community_router)
app.include_router(extras_router)
app.include_router(nerm2_router)
app.include_router(pay_router)
app.include_router(admin_router)
app.include_router(chat_router)
app.include_router(gallery_router)
app.include_router(store_router)
app.include_router(downloads_router)
app.include_router(github_router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
                   allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
async def startup():
    await seed()
    await ensure_indexes()
    await ensure_chat_indexes()
    await seed_gallery()
    await asyncio.to_thread(migrate_blobs_to_disk)
    await add_india_states()
    await migrate_rider_codes()
    host = await db.clubs.find_one({"name": {"$regex": "^Intrepidus Leones Tripura$", "$options": "i"}}, {"_id": 0, "id": 1, "name": 1})
    if host:
        await db.events.update_many({"title": {"$regex": "2027"}, "host_club_id": {"$in": [None, ""]}},
                                    {"$set": {"host_club_id": host["id"], "host_club": host["name"]}})
    app.state.files_task = asyncio.create_task(migrate_files())
    app.state.resume_task = asyncio.create_task(resume_queued())


INDIA_STATES = [("AN", "Andaman & Nicobar"), ("AP", "Andhra Pradesh"), ("BR", "Bihar"), ("CG", "Chhattisgarh"), ("CH", "Chandigarh"),
                ("DD", "Dadra & Nagar Haveli and Daman & Diu"), ("DL", "Delhi"), ("GA", "Goa"), ("GJ", "Gujarat"), ("HR", "Haryana"),
                ("HP", "Himachal Pradesh"), ("JK", "Jammu & Kashmir"), ("JH", "Jharkhand"), ("KA", "Karnataka"), ("KL", "Kerala"),
                ("LA", "Ladakh"), ("LD", "Lakshadweep"), ("MP", "Madhya Pradesh"), ("MH", "Maharashtra"), ("OD", "Odisha"),
                ("PY", "Puducherry"), ("PB", "Punjab"), ("RJ", "Rajasthan"), ("TN", "Tamil Nadu"), ("TS", "Telangana"),
                ("UP", "Uttar Pradesh"), ("UK", "Uttarakhand"), ("WB", "West Bengal")]


async def add_india_states():
    for c, n in INDIA_STATES:
        await db.states.update_one({"code": c}, {"$setOnInsert": {"id": new_id(), "code": c, "name": n, "north_east": False}}, upsert=True)
    await db.states.update_many({"code": {"$in": [c for c, _ in NE_STATES if c != "OT"]}}, {"$set": {"north_east": True}})


async def migrate_rider_codes():
    async for u in db.users.find({"rider_code": {"$not": {"$regex": r"^NERM-[A-Z]{2}\d{2}-[A-Z0-9]{5}$"}}}, {"_id": 0}):
        try:
            await refresh_rider_code(u)
        except Exception as exc:
            logger.error("rider code migration %s: %s", u.get("id"), exc)


async def migrate_files():
    for f in await db.files.find({"is_deleted": False}, {"_id": 0, "storage_path": 1}).to_list(5000):
        with suppress(Exception):
            await asyncio.to_thread(get_object, f["storage_path"])


@app.on_event("shutdown")
async def shutdown():
    await chat_hub.stop()
    app.state.resume_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.resume_task
    client.close()


FRONTEND_BUILD = Path(__file__).resolve().parent.parent / "frontend" / "build"

PAGE_TITLES = {
    "": "North East Riders Meet | NERM Online",
    "login": "Log in | North East Riders Meet",
    "signup": "Create your rider profile | North East Riders Meet",
    "forgot-password": "Forgot password | North East Riders Meet",
    "register": "Register for NERM | North East Riders Meet",
    "register-club": "Register your club | North East Riders Meet",
    "profile": "My profile | North East Riders Meet",
    "id-card": "My NERM ID | North East Riders Meet",
    "bookings": "My bookings | North East Riders Meet",
    "club-approvals": "Club approvals | North East Riders Meet",
    "help": "Help & FAQs | North East Riders Meet",
    "gallery": "Gallery | North East Riders Meet",
    "sponsors": "Sponsors | North East Riders Meet",
    "clubs": "Clubs directory | North East Riders Meet",
    "rides": "Club rides | North East Riders Meet",
    "gate": "Gate scanner | North East Riders Meet",
    "sos-monitor": "SOS monitor | North East Riders Meet",
    "admin": "Admin | North East Riders Meet",
    "admin/audit": "Audit log | Admin | North East Riders Meet",
    "admin/club-logins": "Club logins | Admin | North East Riders Meet",
    "admin/clubs": "Clubs | Admin | North East Riders Meet",
    "admin/content": "Site content | Admin | North East Riders Meet",
    "admin/emails": "Email outbox | Admin | North East Riders Meet",
    "admin/events": "Events | Admin | North East Riders Meet",
    "admin/gate": "Gate scanner | Admin | North East Riders Meet",
    "admin/members": "Members | Admin | North East Riders Meet",
    "admin/payments": "Payments | Admin | North East Riders Meet",
    "admin/registrations": "Registrations | Admin | North East Riders Meet",
    "admin/reports": "Reports | Admin | North East Riders Meet",
    "admin/downloads": "Downloads | Admin | North East Riders Meet",
    "admin/support": "Support | Admin | North East Riders Meet",
    "admin/transfers": "Transfers | Admin | North East Riders Meet",
    "admin/verification": "Verification | Admin | North East Riders Meet",
}


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
async def serve_frontend(full_path: str):
    if full_path.startswith(("api/", "_next/")):
        raise HTTPException(404, "Not Found")
    if FRONTEND_BUILD.is_dir():
        target = (FRONTEND_BUILD / full_path).resolve()
        if full_path and target.is_file() and FRONTEND_BUILD in target.parents:
            return FileResponse(target)
        if "." in full_path.rsplit("/", 1)[-1] or full_path.startswith("static/"):
            raise HTTPException(404, "Not Found")
        index = FRONTEND_BUILD / "index.html"
        if index.is_file():
            key = full_path.strip("/")
            title = PAGE_TITLES.get(key) or (PAGE_TITLES.get(key.split("/")[0]) if key and "/" in key else None)
            if not title:
                return FileResponse(index)
            html = index.read_text(encoding="utf-8")
            html = html.replace("<title>NERM Online | North East Riders Meet</title>", f"<title>{title}</title>", 1)
            return HTMLResponse(html)
    raise HTTPException(404, "Not Found")
