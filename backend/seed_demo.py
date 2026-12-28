"""Create local demo accounts for NERM. Safe to run repeatedly.

Usage: python3 seed_demo.py   (from the backend folder, with backend/.env present)
"""
import asyncio

from core import db, client, hash_pw, new_id, new_rider_code, now_iso

PASSWORD = "Nerm@2027!"

ACCOUNTS = [
    {"email": "admin@nerm.test", "name": "Demo Super Admin", "phone": "9000000001", "roles": ["super_admin"],
     "dl": "AS01 2027 000001", "state": "AS", "blood": "O+", "club": False},
    {"email": "registration@nerm.test", "name": "Demo Registration Admin", "phone": "9000000002", "roles": ["registration_admin"],
     "dl": "AS01 2027 000002", "state": "AS", "blood": "B+", "club": False},
    {"email": "finance@nerm.test", "name": "Demo Finance Admin", "phone": "9000000003", "roles": ["finance_admin"],
     "dl": "AS01 2027 000003", "state": "AS", "blood": "A+", "club": False},
    {"email": "rider@nerm.test", "name": "Demo Rider", "phone": "9000000004", "roles": [],
     "dl": "AS01 2027 000004", "state": "AS", "blood": "O+", "club": True},
    {"email": "rider2@nerm.test", "name": "Demo Rider Two", "phone": "9000000005", "roles": [],
     "dl": "MN01 2027 000005", "state": "MN", "blood": "AB+", "club": False},
]


async def main():
    for a in ACCOUNTS:
        email = a["email"].lower()
        state = await db.states.find_one({"code": a["state"]}, {"_id": 0, "id": 1})
        club = await db.clubs.find_one({"status": "active"}, {"_id": 0, "id": 1}) if a["club"] else None
        existing = await db.users.find_one({"email": email}, {"_id": 0})
        region = {"country_code": "IN", "state_id": state["id"] if state else None, "district_code": "00", "dl_number": a["dl"]}
        base = {
            "name": a["name"], "phone": a["phone"], "country_code": "IN", "country": "India",
            "state_id": region["state_id"], "district_code": "00", "district": "Guwahati",
            "dl_number": a["dl"], "blood_group": a["blood"], "roles": a["roles"],
            "status": "active", "email_verified": True,
            "club_id": club["id"] if club else None, "club_status": "verified" if club else "none",
            "emergency_contacts": [{"id": new_id(), "name": "Demo Emergency Contact", "relation": "Family", "phone": "9000000099"}],
            "motorcycles": [{"make": "Royal Enfield", "model": "Classic 350", "reg_no": "AS01 DEMO 27", "year": "2026"}],
            "password_hash": hash_pw(PASSWORD),
        }
        if existing:
            await db.users.update_one({"id": existing["id"]}, {"$set": base, "$inc": {"token_version": 1}})
            uid, code = existing["id"], existing["rider_code"]
        else:
            code = await new_rider_code(region)
            uid = new_id()
            await db.users.insert_one({"id": uid, "rider_code": code, "email": email, **base,
                                       "state_scope": [], "club_scope": [], "attended_years": [],
                                       "created_at": now_iso()})
        club_name = "sample club" if club else "no club"
        print(f"{email:<24} {code:<16} {','.join(a['roles']) or 'rider':<20} {club_name}")

    print(f"\nPassword for all demo accounts: {PASSWORD}")
    client.close()


if __name__ == "__main__":
    asyncio.run(main())
