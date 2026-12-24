import os, sys, requests
from pymongo import MongoClient

API = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8001/api"
db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def cap():
    c = requests.get(f"{API}/auth/captcha").json()
    return {"captcha_id": c["captcha_id"], "captcha_answer": db.captchas.find_one({"id": c["captcha_id"]})["answer"]}


def reg(name, email, pw="Test@1234"):
    requests.post(f"{API}/auth/signup/code", json={"email": email, **cap()})
    doc = db.email_codes.find_one({"kind": "signup", "email": email.lower()}) or {}
    r = requests.post(f"{API}/auth/register", json={"name": name, "email": email, "phone": "9000000000", "password": pw,
                                                    "email_code": doc.get("test_code", "000000")})
    if r.status_code == 400:
        r = requests.post(f"{API}/auth/login", json={"identifier": email, "password": pw, **cap()})
    r.raise_for_status()
    return r.json()


def H(t):
    return {"Authorization": f"Bearer {t}"}


a = reg("TEST_Rider One", "test_rider1@example.com")
t = a["token"]
states = requests.get(f"{API}/states").json()
clubs = requests.get(f"{API}/clubs").json()
p = requests.put(f"{API}/me/profile", headers=H(t), json={"dob": "1990-01-01", "blood_group": "O+", "state_id": states[0]["id"], "club_id": clubs[0]["id"],
                 "emergency_contacts": [{"name": "Mom", "relation": "Mother", "phone": "9111111111"}], "motorcycles": [{"make": "Royal Enfield", "model": "Classic 350", "reg_no": "AS01AB1234", "year": "2020"}], "consent_accepted": True})
print("profile", p.status_code, p.json().get("profile_missing"))
site = requests.get(f"{API}/public/site").json()
ev = site["event"]
b = requests.post(f"{API}/events/{ev['id']}/bookings", headers=H(t), json={"booking_type": "self", "items": [{"rider_code": a["user"]["rider_code"], "package_id": ev["packages"][0]["id"]}], "rules_accepted": True, "privacy_accepted": True})
print("booking", b.status_code, b.json().get("status"), b.json().get("ref"), b.text[:200] if b.status_code != 200 else "")
