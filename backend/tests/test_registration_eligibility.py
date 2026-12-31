from logic import event_year, registration_eligibility, user_ban_years


def _complete_user(**overrides):
    user = {
        "id": "u1", "name": "Rider One", "phone": "9000000000", "photo_path": "/photo.jpg",
        "dl_number": "DL-01", "blood_group": "O+", "state_id": "s1",
        "emergency_contacts": [{"name": "Contact", "phone": "9000000001"}],
        "club_id": "c1", "club_status": "verified",
    }
    user.update(overrides)
    return user


def test_event_year_prefers_edition_year_then_date():
    assert event_year({"edition_year": "2027", "start_date": "2028-01-01"}) == 2027
    assert event_year({"start_date": "2028-02-01"}) == 2028


def test_registration_blocked_until_club_approved():
    assert registration_eligibility(_complete_user(), {"edition_year": 2027}) == (None, None)
    kind, why = registration_eligibility(_complete_user(club_status="pending"), {"edition_year": 2027})
    assert kind == "club" and "waiting" in why
    kind, why = registration_eligibility(_complete_user(club_id=None, club_status=None), {"edition_year": 2027})
    assert kind == "club" and "join a club" in why


def test_registration_blocked_when_profile_incomplete():
    kind, why = registration_eligibility(_complete_user(photo_path="", emergency_contacts=[]), {"edition_year": 2027})
    assert kind == "profile"
    assert "Photo" in why and "Emergency number" in why


def test_year_wise_ban_blocks_only_selected_editions():
    user = _complete_user(ban_years=[2027, "2028"], ban_reason="Rule violation")
    assert user_ban_years(user) == [2027, 2028]
    kind, why = registration_eligibility(user, {"edition_year": 2027})
    assert kind == "banned"
    assert "NERM 2027" in why and "Rule violation" in why
    assert registration_eligibility(user, {"edition_year": 2029}) == (None, None)


def test_ban_takes_priority_over_profile_and_club_checks():
    user = _complete_user(club_status="pending", photo_path="", ban_years=[2027])
    kind, _ = registration_eligibility(user, {"edition_year": 2027})
    assert kind == "banned"
