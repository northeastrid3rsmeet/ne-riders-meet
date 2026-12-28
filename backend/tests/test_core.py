import pytest

import core


def test_password_hash_roundtrip():
    hashed = core.hash_pw("Secret@123")
    assert hashed != "Secret@123"
    assert core.verify_pw("Secret@123", hashed)
    assert not core.verify_pw("wrong", hashed)
    assert not core.verify_pw("x", "not-a-hash")


def test_token_encodes_subject_and_version():
    token = core.make_token({"id": "u1", "token_version": 3})
    payload = core.jwt.decode(token, core.JWT_SECRET, algorithms=["HS256"])
    assert payload["sub"] == "u1"
    assert payload["v"] == 3


def test_role_checks():
    super_admin = {"roles": ["super_admin"]}
    mod = {"roles": ["club_moderator"], "club_scope": ["c1"]}
    rider = {"roles": []}
    assert core.has_role(super_admin, "auditor")
    assert core.has_role(mod, "club_moderator")
    assert not core.has_role(rider, "auditor")
    assert core.mod_clubs(mod) == ["c1"]
    assert core.mod_clubs(rider) == []
    assert core.is_staff(mod)
    assert not core.is_staff(rider)


def test_public_user_strips_private_fields():
    user = {"id": "u1", "name": "A", "password_hash": "h", "_id": 1, "token_version": 2, "roles": []}
    assert core.public_user(user) == {"id": "u1", "name": "A", "roles": []}


@pytest.mark.parametrize("value", ["=SUM(A1)", "+1", "-2", "@cmd", "|x", "%y", "\tfoo", "  =cmd"])
def test_csv_safe_neutralises_formulas(value):
    out = core.csv_safe(value)
    assert out.startswith("'")


@pytest.mark.parametrize("value", [None, "", "plain", "123"])
def test_csv_safe_leaves_plain_values(value):
    expected = "" if value is None else str(value)
    assert core.csv_safe(value) == expected


def test_identity_brands_valid():
    out = core.normalize_identity_brands('[{"name":" Club A ","role":"Host","logo":""}]')
    assert out == '[{"name": "Club A", "role": "Host", "description": "", "logo": ""}]'
    assert core.normalize_identity_brands("") == "[]"
    assert core.normalize_identity_brands([]) == "[]"


def test_identity_brands_rejects_bad_input():
    for bad in ("not json", '{"name":"x"}', '[{"role":"no name"}]', '[{"name":123}]', '[{"name":"x"*121}]'):
        with pytest.raises(ValueError):
            core.normalize_identity_brands(bad)
