import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import db, new_id, notify_approvers, now_iso, require

router = APIRouter(prefix="/api")
P = {"_id": 0}
ADMIN = require("registration_admin")

GALLERY_SEED = [
    {"media_type": "video", "media_path": "/gallery/9deff0a943da4045833788fe2ba69514.mp4", "title": "SMK – Official Safety Partner of NERM 2026", "caption": "Proud to have SMK as the Official Safety Partner of NERM 2026. Together, we’re strengthening our commitment to rider safety, protection, and a safer riding culture. Stronger partnerships, safer rides", "date": "16 Oct 2026"},
    {"media_type": "image", "media_path": "/gallery/f05e019459c5424da5e46bd03dc206e9.jpeg", "title": "Hon’ble Shri Sanjeet Kharel, Patron of NERM 2026", "caption": "Hon’ble Shri Sanjeet Kharel, Patron of NERM 2026, receiving a memento from the Chief and senior members of the Open Road Wanderers Motorcycle Club, as a token of appreciation and respect for his continued support and encouragement towards NERM 2026.", "date": "21 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/d12ca3b4a7af48e8bdcf92af8232f58a.jpeg", "title": "Hon’ble Shri Sanjeet Kharel, Patron, NERM 2026", "caption": "Hon’ble MLA Shri Sanjeet Kharel, a valued supporter and Patron of NERM 2026", "date": "21 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/2e4194bb77b345c3859e625784b85e7b.jpeg", "title": "NERM 2026 Venue", "caption": "Birds Eye View", "date": "17 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/d1f61d960d72471a8e6340d3b53de617.jpeg", "title": "NERM 2026 Venue", "caption": "View From West Bengal", "date": "17 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/794ce82a2cf44fc4946fdf9c5691efb4.jpeg", "title": "NERM 2026 Venue", "caption": "Aerial View NERM 2026", "date": "17 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/c1ab4664f9b7484db16fcd2a7ab13cb1.jpeg", "title": "NERM 2026 Venue", "caption": "NERM 2026 Venue", "date": "17 Sep 2026"},
    {"media_type": "image", "media_path": "/gallery/b9ff1c9e18604a22875268d9175d47c9.jpg", "title": "Riding Bird..", "caption": "", "date": "20 Aug 2026"},
    {"media_type": "image", "media_path": "/gallery/e0b9d9f6e5404a488f0b143a7a302c64.jpg", "title": "Ride...", "caption": "", "date": "20 Aug 2026"},
    {"media_type": "image", "media_path": "/gallery/9ea86f73030944ec89913a8a6b37e3b7.jpg", "title": "Memories", "caption": "", "date": "20 Aug 2026"},
    {"media_type": "image", "media_path": "/gallery/30ddaabd31a8459d8b4ffaa5d7edf93b.jpg", "title": "The Core Team", "caption": "NERM 2026, Sikkim", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/b08db9210e044834b34f0637ab0f24a8.jpeg", "title": "Shri P.S. Tamang (Golay), HCM, Sikkim", "caption": "Chief Patron, NERM 2026, Sikkim", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/bb2c8cc08f9f423d8fb161e41a35cc63.jpeg", "title": "The Man, the vision. Our Chief Patron", "caption": "Hon'ble Chief Minister, Sikkim", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/765c0a90fd3f4612acbdc0bae49fe826.jpg", "title": "Passion...", "caption": "NERM", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/244d6b6e13594431bc110bad4059e9b9.jpg", "title": "The silence, The Roar...", "caption": "", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/13397fd9811f4fff9c35ada123c21a78.jpg", "title": "Celebration..", "caption": "NERM", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/8b7892f68fb54e9cbdfec6f17fda0d02.jpg", "title": "the route, the ride and the Riders..", "caption": "NERM", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/d4addaffa75c4d11bd6fa1ff0e294433.jpg", "title": "Chitter Chatter..", "caption": "", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/1e399d06808b4c78bb29cc6fa23d6270.jpg", "title": "Through the Eternity", "caption": "", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/bcef655b04f547a49863d1d752192242.jpg", "title": "Serene..", "caption": "", "date": "27 Jul 2026"},
    {"media_type": "image", "media_path": "/gallery/b041b1aff9ef4f1cbe276a0ca7b2559a.jpg", "title": "Female Riders", "caption": "NERM", "date": "27 Jul 2026"},
]


async def seed_gallery() -> None:
    if not await db.gallery.count_documents({}):
        await db.gallery.insert_many([
            {**item, "id": new_id(), "sort": i, "published": True, "created_at": now_iso()}
            for i, item in enumerate(GALLERY_SEED)
        ])


class GalleryIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    caption: str = Field(default="", max_length=1000)
    date: str = Field(default="", max_length=40)
    media_type: str = Field(default="image", pattern=r"^(image|video)$")
    media_path: str = Field(min_length=1, max_length=600)
    published: bool = True
    sort: Optional[int] = None


def _clean_media(body: GalleryIn) -> dict:
    path = body.media_path.strip()
    if not (path.startswith("/") or path.startswith("https://") or path.startswith("http://")):
        raise HTTPException(400, "Media path must be a site path or http(s) URL")
    return {"title": body.title.strip(), "caption": body.caption.strip(), "date": body.date.strip(),
            "media_type": body.media_type, "media_path": path, "published": bool(body.published)}


@router.get("/gallery")
async def public_gallery():
    return await db.gallery.find({"published": True}, P).sort([("sort", 1), ("created_at", 1)]).to_list(500)


@router.get("/admin/gallery")
async def admin_gallery(user=Depends(ADMIN)):
    return await db.gallery.find({}, P).sort([("sort", 1), ("created_at", 1)]).to_list(500)


@router.post("/admin/gallery", status_code=201)
async def add_gallery(body: GalleryIn, user=Depends(ADMIN)):
    doc = _clean_media(body)
    if body.sort is None:
        last = await db.gallery.find_one({}, P, sort=[("sort", -1)])
        doc["sort"] = (last.get("sort", -1) + 1) if last else 0
    else:
        doc["sort"] = body.sort
    doc.update({"id": new_id(), "created_at": now_iso()})
    await db.gallery.insert_one(doc.copy())
    return doc


@router.put("/admin/gallery/{item_id}")
async def update_gallery(item_id: str, body: GalleryIn, user=Depends(ADMIN)):
    doc = _clean_media(body)
    if body.sort is not None:
        doc["sort"] = body.sort
    r = await db.gallery.update_one({"id": item_id}, {"$set": doc})
    if not r.matched_count:
        raise HTTPException(404, "Gallery item not found")
    return await db.gallery.find_one({"id": item_id}, P)


@router.delete("/admin/gallery/{item_id}")
async def delete_gallery(item_id: str, user=Depends(ADMIN)):
    r = await db.gallery.delete_one({"id": item_id})
    if not r.deleted_count:
        raise HTTPException(404, "Gallery item not found")
    return {"ok": True}


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
SPONSOR_INTERESTS = {"Platinum Sponsor", "Gold Sponsor", "Silver Sponsor", "Goody Bag Partner", "Marketing Freebies Partner", "Custom Partnership"}


class SponsorEnquiryIn(BaseModel):
    company_name: str = Field(min_length=1, max_length=160)
    contact_person: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    phone: str = Field(min_length=1, max_length=30)
    interest: str = Field(min_length=1, max_length=60)
    website: str = Field(default="", max_length=300)
    message: str = Field(default="", max_length=3000)
    honeypot: str = Field(default="", max_length=200)


@router.post("/sponsor-enquiry", status_code=201)
async def sponsor_enquiry(body: SponsorEnquiryIn):
    if body.honeypot:
        return {"ok": True}
    email = body.email.strip().lower()
    phone = re.sub(r"[\s\-()]", "", body.phone.strip())
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "Please enter a valid email address.")
    if not re.fullmatch(r"(\+?91)?\d{10}", phone):
        raise HTTPException(400, "Please enter a valid 10-digit mobile number.")
    if body.interest.strip() not in SPONSOR_INTERESTS:
        raise HTTPException(400, "Please select a sponsorship interest.")
    rec = {"id": new_id(), "company_name": body.company_name.strip(), "contact_person": body.contact_person.strip(),
           "email": email, "phone": phone, "interest": body.interest.strip(), "website": body.website.strip(),
           "message": body.message.strip(), "status": "new", "created_at": now_iso()}
    await db.sponsor_leads.insert_one(rec.copy())
    await notify_approvers(f"New sponsor enquiry from {rec['company_name']} ({rec['interest']}) — awaiting response",
                           kind="sponsor", link="/admin/content")
    return {"ok": True, "id": rec["id"]}


@router.get("/admin/sponsor-leads")
async def sponsor_leads(user=Depends(ADMIN)):
    return await db.sponsor_leads.find({}, P).sort("created_at", -1).to_list(500)
