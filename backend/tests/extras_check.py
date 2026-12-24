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
