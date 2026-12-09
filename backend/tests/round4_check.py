import requests
from extras_check import API, db, login

H = {"Authorization": "Bearer " + login("test_admin@example.com", "Admin@12345")["token"]}
R = {"Authorization": "Bearer " + login("test_rider1@example.com", "Test@1234")["token"]}
t = requests.get(f"{API}/auth/captcha", params={"mode": "text"}).json()
print("text captcha", t.get("question"))
ans = db.captchas.find_one({"id": t["captcha_id"]})["answer"]
reg = requests.post(f"{API}/auth/register", json={"name": "TEST_Delete Me", "email": "test_delete_me@example.com", "phone": "9000000099",
                                                   "password": "Test@1234", "captcha_id": t["captcha_id"], "captcha_answer": ans})
print("register via text captcha", reg.status_code)
D = {"Authorization": "Bearer " + reg.json()["token"]}
TEST_CODE = reg.json()["user"]["rider_code"]
print("delete wrong pw", requests.post(f"{API}/me/delete-account", headers=D, json={"password": "nope"}).status_code)
print("delete", requests.post(f"{API}/me/delete-account", headers=D, json={"password": "Test@1234"}).status_code,
      "token after", requests.get(f"{API}/auth/me", headers=D).status_code)
print("deleted doc", {k: v for k, v in db.users.find_one({"name": "Deleted rider", "email": {"$regex": "deleted.invalid"}}, {"_id": 0, "name": 1, "phone": 1, "status": 1}).items()})
club = requests.get(f"{API}/clubs").json()[0]
ride = requests.post(f"{API}/rides", headers=H, json={"club_id": club["id"], "title": "TEST_ ride", "ride_date": "2027-02-01", "start_point": "Aaa", "destination": "Bbb"}).json()
e = requests.put(f"{API}/rides/{ride['id']}", headers=H, json={"club_id": club["id"], "title": "TEST_ ride edited", "ride_date": "2027-02-02", "start_point": "Aaa", "destination": "Ccc", "max_riders": 5})
print("ride edit", e.status_code, e.json().get("destination"))
print("cancel twice", requests.post(f"{API}/rides/{ride['id']}/cancel", headers=H).status_code, requests.post(f"{API}/rides/{ride['id']}/cancel", headers=H).status_code)
s = requests.post(f"{API}/sos", headers=R, json={"message": "TEST_ loc"}).json()
loc = requests.post(f"{API}/sos/{s['id']}/location", headers=R, json={"lat": 26.1, "lon": 91.7}).json()
print("sos location", loc.get("lat"), loc.get("notified"), loc.get("email_status"))
print("zone anon", requests.post(f"{API}/zone/detect", json={"lat": 26.14, "lon": 91.73}).json())
print("share", requests.get(f"{API}/share").text[:160])
db.sos.delete_many({"message": {"$regex": "^TEST_"}})
db.rides.delete_many({"title": {"$regex": "^TEST_"}})
db.notifications.delete_many({"text": {"$regex": "TEST_"}})
db.users.delete_one({"rider_code": TEST_CODE, "status": "deleted"})
