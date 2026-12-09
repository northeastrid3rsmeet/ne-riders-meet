import os

import requests
from pymongo import MongoClient

API = "http://localhost:8001/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def login(email, pw):
    c = requests.get(f"{API}/auth/captcha").json()
    ans = db.captchas.find_one({"id": c["captcha_id"]})["answer"]
    r = requests.post(f"{API}/auth/login", json={"identifier": email, "password": pw, "captcha_id": c["captcha_id"], "captcha_answer": ans})
    r.raise_for_status()
    return r.json()


a = login("test_admin@example.com", "Admin@12345")
H = {"Authorization": "Bearer " + a["token"]}
r = login("test_rider1@example.com", "Test@1234")
R = {"Authorization": "Bearer " + r["token"]}
club = requests.get(f"{API}/clubs").json()[0]
ride = requests.post(f"{API}/rides", headers=H, json={"club_id": club["id"], "title": "TEST_ Sunday ride", "ride_date": "2027-01-10",
                                                      "start_point": "Guwahati", "destination": "Shillong"})
print("create", ride.status_code)
rid = ride.json()["id"]
print("rider join (pending member)", requests.post(f"{API}/rides/{rid}/join", headers=R).status_code)
print("rider create", requests.post(f"{API}/rides", headers=R, json={"club_id": club["id"], "title": "TEST_ x", "ride_date": "2027-01-10",
                                                                    "start_point": "a b", "destination": "c d"}).status_code)
s = requests.post(f"{API}/sos", headers=R, json={"lat": 26.14, "lon": 91.73, "message": "TEST_ flat tyre"})
print("sos", s.status_code, {k: s.json().get(k) for k in ("notified", "emailed")})
print("rider list sos", requests.get(f"{API}/sos", headers=R).status_code)
lst = requests.get(f"{API}/sos", headers=H).json()
print("admin sos", len(lst))
print("lookup", requests.get(f"{API}/rider-lookup/{r['user']['rider_code']}", headers=H).json())
print("notif", requests.get(f"{API}/me/notifications", headers=H).json()[:1])
