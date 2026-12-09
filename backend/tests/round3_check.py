import requests
from extras_check import API, R, H, db, login
from core import hash_pw

c = requests.get(f"{API}/auth/captcha").json()
ans = db.captchas.find_one({"id": c["captcha_id"]})["answer"]
r = requests.post(f"{API}/auth/forgot-password", json={"email": "test_rider1@example.com", "captcha_id": c["captcha_id"], "captcha_answer": ans})
print("forgot", r.status_code, r.json())
db.password_resets.update_one({"email": "test_rider1@example.com"}, {"$set": {"code_hash": hash_pw("123456")}})
print("wrong code", requests.post(f"{API}/auth/reset-password", json={"email": "test_rider1@example.com", "code": "000000", "new_password": "Test@1234"}).status_code)
print("reset", requests.post(f"{API}/auth/reset-password", json={"email": "test_rider1@example.com", "code": "123456", "new_password": "Test@1234"}).status_code)
print("old token after reset", requests.get(f"{API}/auth/me", headers=R).status_code)
R2 = {"Authorization": "Bearer " + login("test_rider1@example.com", "Test@1234")["token"]}
s1 = requests.post(f"{API}/sos", headers=R2, json={"message": "TEST_ no location"}).json()
s2 = requests.post(f"{API}/sos", headers=R2, json={"lat": 26.1, "lon": 91.7}).json()
print("sos", s1.get("email_status"), s1.get("notified"), "| retry dup", s2.get("duplicate"), s2.get("lat"), s2["id"] == s1["id"])
H2 = {"Authorization": "Bearer " + login("test_admin@example.com", "Admin@12345")["token"]}
print("ack", requests.post(f"{API}/sos/{s1['id']}/status", headers=H2, json={"status": "acknowledged"}).status_code)
print("mine", [(x["status"], x.get("acknowledged_by")) for x in requests.get(f"{API}/sos/mine", headers=R2).json()][:1])
st = requests.get(f"{API}/states").json()[0]
print("zone manual", requests.post(f"{API}/zone/detect", json={"state_id": st["id"]}).json())
print("video none", requests.get(f"{API}/home-video").status_code)
db.sos.delete_many({"rider_name": {"$regex": "^TEST_"}})
db.notifications.delete_many({"text": {"$regex": "TEST_"}})
