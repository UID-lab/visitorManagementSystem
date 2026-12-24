"""Run the published Swagger operations against a seeded, disposable local stack."""
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

base = os.getenv("VMS_VERIFY_URL", "http://localhost:5173").rstrip("/")
mailpit = os.getenv("VMS_VERIFY_MAILPIT", "http://localhost:8025").rstrip("/")
for url in (base, mailpit):
    assert urllib.parse.urlsplit(url).hostname in ("localhost", "127.0.0.1", "::1"), "Use a disposable local app and Mailpit"
covered = set()

spec = {}


def check_shape(schema, data, label):
    """Check documented JSON response fields without requiring a Python package."""
    if "$ref" in schema:
        check_shape(spec["components"]["schemas"][schema["$ref"].rsplit("/", 1)[1]], data, label)
        return
    if data is None and schema.get("nullable"):
        return
    if "oneOf" in schema:
        for variant in schema["oneOf"]:
            try:
                check_shape(variant, data, label)
                return
            except AssertionError:
                pass
        raise AssertionError(f"{label} does not match any documented variant")
    kind = schema.get("type")
    types = {"object": (dict,), "array": (list,), "boolean": (bool,), "string": (str,),
             "integer": (int,), "number": (int, float)}
    if kind in types:
        assert type(data) in types[kind], (label, kind, type(data).__name__)
    if "enum" in schema:
        assert data in schema["enum"], (label, "unexpected enum value")
    if kind == "object":
        for prop in schema.get("required", ()):
            assert prop in data, (label, f"missing {prop}")
        for prop, field_schema in schema.get("properties", {}).items():
            if prop in data:
                check_shape(field_schema, data[prop], f"{label}.{prop}")
    if kind == "array":
        for item in data:
            check_shape(schema.get("items", {}), item, f"{label}[]")


def http(method, path, expected, bearer=None, data=None, template=None, mime=None):
    url = base + path
    encoded = None if data is None else json.dumps(data).encode()
    headers = {"Origin": base}
    if bearer:
        headers["Authorization"] = "Bearer " + bearer
    if encoded:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=encoded, headers=headers, method=method)
    try:
        reply = urllib.request.urlopen(request, timeout=20)
    except urllib.error.HTTPError as error:
        reply = error
    with reply:
        raw = reply.read()
        assert reply.status == expected, (method, path, expected, reply.status, raw[:300])
        kind = reply.headers.get_content_type()
        assert not mime or kind == mime, (path, kind)
        operation = (method.lower(), template or path.split("?")[0])
        covered.add(operation)
        if kind == "application/json" and raw:
            result = json.loads(raw)
            if expected < 300 and spec:
                response = spec["paths"].get(operation[1], {}).get(operation[0], {}).get("responses", {}).get(str(expected), {})
                schema = response.get("content", {}).get(kind, {}).get("schema", {})
                check_shape(schema, result, path)
            return result
        return raw


def login(email, password="Dev@12345"):
    return http("POST", "/v1/auth/login", 200, data={"email": email, "password": password})


def mailbox_token(email, sender):
    for _ in range(16):
        with urllib.request.urlopen(mailpit + "/api/v1/search?" + urllib.parse.urlencode({"query": "to:" + email})) as reply:
            messages = json.load(reply)["messages"]
        for message in messages:
            if message["Subject"] == "Set a new HATSOFF password":
                with urllib.request.urlopen(mailpit + "/api/v1/message/" + message["ID"]) as reply:
                    body = json.load(reply)
                assert body["From"]["Address"] == sender
                return re.search(r"set-password#([A-Za-z0-9_-]{43})", body["Text"])[1]
        time.sleep(.5)
    raise AssertionError("No password reset link appeared in Mailpit")



def check_pass_email(email, token, pending=False, active=False, visitor_name=None):
    subject = "Hatsoff active visitor pass" if active else "Hatsoff visitor pass · Pending approval" if pending else "Hatsoff visitor pass"
    expected_text = "Keep this active pass" if active else "Gate entry requires approval." if pending else "Show this QR code at the gate."
    for _ in range(30):
        with urllib.request.urlopen(mailpit + "/api/v1/search?" + urllib.parse.urlencode({"query": "to:" + email})) as response:
            hits = json.load(response)["messages"]
        for item in hits:
            if item["Subject"] != subject:
                continue
            message_url = mailpit + "/api/v1/message/" + item["ID"]
            with urllib.request.urlopen(message_url) as response:
                message = json.load(response)
            if "cid:visitor-pass-" not in message["HTML"]:
                continue
            assert token not in message["Text"], "Raw QR token must not appear in email text"
            assert "cid:visitor-pass-" in message["HTML"]
            assert expected_text in message["Text"]
            if visitor_name:
                assert f"Visitor: {visitor_name}" in message["Text"], message["Text"]
            attachment = next(part for part in (message.get("Attachments") or []) + (message.get("Inline") or [])
                              if part["FileName"] == "hatsoff-visitor-pass.png")
            with urllib.request.urlopen(message_url + "/part/" + attachment["PartID"]) as response:
                assert response.read(8) == b"\x89PNG\r\n\x1a\n"
            return
        time.sleep(0.5)
    raise AssertionError("Expected visitor pass email did not arrive")

def run():
    global spec
    spec = http("GET", "/docs-json", 200)
    expected = {(method, path) for path, value in spec["paths"].items()
                for method in value if method in ("get", "post", "patch", "delete", "put")}
    http("GET", "/v1/health/live", 200)
    http("GET", "/v1/health", 200)
    admin_email = "admin.blr@hal.example.com"
    users = {}
    for role, email in {"admin": admin_email, "super": "super.admin@hal.example.com",
                        "host": "host.ravi@hal.example.com", "security": "security.blr@hal.example.com",
                        "reception": "reception.blr@hal.example.com", "approver": "approver.blr@hal.example.com"}.items():
        users[role] = login(email)
    admin, superuser, host, security, reception, approver = [users[role]["accessToken"] for role in
        ("admin", "super", "host", "security", "reception", "approver")]
    refreshed = http("POST", "/v1/auth/refresh", 201, data={"refreshToken": users["host"]["refreshToken"]})
    host = refreshed["accessToken"]
    assert http("GET", "/v1/auth/me", 200, host)["userId"] == "user-host-ravi"
    code = uuid.uuid4().hex[:10]
    branding = {"headline": "Visitor operations " + code, "announcement": "Gate update " + code,
                "position": "left", "syncHero": True, "hero": None, "overview": None, "logo": None}
    original_branding = http("GET", "/v1/branding", 200)["settings"]
    http("PATCH", "/v1/branding", 401, data=branding)
    http("PATCH", "/v1/branding", 403, admin, branding)
    published = http("PATCH", "/v1/branding", 200, superuser, branding)
    for bearer in (None, admin, host, approver, security, reception):
        assert http("GET", "/v1/branding", 200, bearer)["settings"] == branding
        unchanged = http("GET", "/v1/branding?revision=" + published["revision"], 200, bearer)
        assert unchanged == {"revision": published["revision"], "unchanged": True}
    accented_branding = {**branding, "primaryAccentColor": "#0ea5e9", "brandName": "HATSOFF Visitor Management"}
    accented = http("PATCH", "/v1/branding", 200, superuser, accented_branding)
    assert http("GET", "/v1/branding", 200, superuser)["settings"] == accented_branding
    http("PATCH", "/v1/branding", 400, superuser, {**branding, "hero": "data:image/jpeg;base64,eA=="})
    defaults = {"headline": "Visitor operations", "announcement": "Register guests, manage gate access, and see who’s on site from one workspace.",
                "position": "center", "syncHero": True, "logo": None, "hero": None, "overview": None}
    http("PATCH", "/v1/branding", 200, superuser, original_branding or defaults)
    employee = {"email": f"staff-{code}@example.test", "fullName": "Contract employee",
                "branchId": "branch-blr", "department": "QA", "role": "HOST", "employeeCode": f"QA-{code}"}
    initial = "Fixture-password-1!"
    new = "Changed-password-2!"
    created = http("POST", "/v1/employees", 201, admin, {**employee, "password": initial})
    emp_id = created["id"]
    assert http("GET", "/v1/employees", 200, admin)["rows"][0]["id"] == emp_id
    roster = {"email": f"bulk-{code}@example.test", "fullName": "Contract bulk employee",
              "department": "QA", "employeeCode": f"BULK-{code}", "password": initial}
    imported = http("POST", "/v1/employees/bulk", 201, admin, {"branchId": "branch-blr", "rows": [roster]})
    assert imported["created"] == 1 and imported["welcomeEmailsSent"] == 1 and [row["welcomeEmail"] for row in imported["employees"]] == ["sent"]
    http("PATCH", f"/v1/employees/{emp_id}", 200, admin, {**employee, "department": "Testing"}, "/v1/employees/{id}")
    assert http("GET", "/v1/employees?search=" + employee["email"], 200, admin)["rows"][0]["department"] == "Testing"
    old = login(employee["email"], initial)
    for attempt in range(3):
        failure = http("POST", "/v1/auth/login", 401, data={"email": employee["email"], "password": "nope"})
        assert failure["code"] == ("PASSWORD_HELP" if attempt == 2 else "UNAUTHORIZED")
    confirmation = http("POST", "/v1/auth/password-reset/request", 202, data={"email": employee["email"]})
    assert confirmation == http("POST", "/v1/auth/password-reset/request", 202, data={"email": f"absent-{code}@example.test"})
    assert any(row["userId"] == emp_id for row in http("GET", "/v1/employees/password-resets", 200, admin))
    route = f"/v1/employees/{emp_id}/password-reset"
    route_template = "/v1/employees/{id}/password-reset"
    http("POST", route, 403, security, template=route_template)
    http("POST", "/v1/employees/user-super/password-reset", 403, superuser, template=route_template)
    assert http("POST", route, 200, admin, template=route_template)["status"] == "ISSUED"
    assert all(row["userId"] != emp_id for row in http("GET", "/v1/employees/password-resets", 200, admin))
    http("GET", "/v1/auth/me", 401, old["accessToken"])
    http("POST", "/v1/auth/refresh", 401, data={"refreshToken": old["refreshToken"]})
    token = mailbox_token(employee["email"], admin_email)
    http("POST", "/v1/auth/password-reset/complete", 200, data={"token": token, "password": new})
    http("POST", "/v1/auth/password-reset/complete", 409, data={"token": token, "password": new})
    login(employee["email"], new)
    http("DELETE", f"/v1/employees/{emp_id}", 204, admin, template="/v1/employees/{id}")

    other = {**employee, "email": f"other-{code}@example.test", "employeeCode": f"NSK-{code}",
             "branchId": "branch-nsk", "fullName": "Nashik contract employee"}
    nsk = http("POST", "/v1/employees", 201, superuser, {**other, "password": initial})
    other_id = nsk["id"]
    http("POST", "/v1/auth/password-reset/request", 202, data={"email": other["email"]})
    assert all(row["userId"] != other_id for row in http("GET", "/v1/employees/password-resets", 200, admin))
    assert any(row["userId"] == other_id for row in http("GET", "/v1/employees/password-resets", 200, superuser))
    other_route = f"/v1/employees/{other_id}/password-reset"
    http("POST", other_route, 403, admin, template=route_template)
    http("POST", other_route, 200, superuser, template=route_template)
    other_token = mailbox_token(other["email"], "super.admin@hal.example.com")
    http("POST", "/v1/auth/password-reset/complete", 200, data={"token": other_token, "password": new})
    http("DELETE", f"/v1/employees/{other_id}", 204, superuser, template="/v1/employees/{id}")

    now = dt.datetime.now(dt.timezone.utc)
    # Small synthetic JPEG fixture, committed with no visitor PII.
    image = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAMAAwDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgigyIAAB/9k="
    booking = {"hostUserId": "user-host-ravi", "hostEmployeeId": "EMP-0005", "branchId": "branch-blr",
               "visitor": {"fullName": "Contract visitor " + code, "email": f"visitor-{code}@example.test",
                           "phone": "+442071234567", "nationality": "GB", "division": "QA"},
               "companions": [{"fullName": "Contract companion", "email": f"group-{code}@example.test"}],
               "meeting": {"category": "MEETING", "subject": "Contract check", "agenda": "Verify the API contract"},
               "scheduledStart": (now + dt.timedelta(minutes=2)).isoformat(),
               "scheduledEnd": (now + dt.timedelta(hours=2)).isoformat()}
    walk = {**booking, "source": "WALK_IN", "identityEvidence": [{"face": image, "governmentId": image}] * 2}
    invalid = {**walk, "visitor": {key: value for key, value in walk["visitor"].items() if key != "email"}}
    http("POST", "/v1/visits", 400, reception, invalid)
    past = (now - dt.timedelta(minutes=10)).isoformat()
    http("POST", "/v1/visits", 422, reception, {**walk, "scheduledStart": past})
    http("POST", "/v1/visits", 422, host, {**booking, "source": "PRE_REG", "scheduledStart": past})
    result = http("POST", "/v1/visits", 201, reception, {**walk, "scheduledStart": dt.datetime.now(dt.timezone.utc).isoformat()})
    visit, qr = result["visit"]["id"], result["qrToken"]
    assert result["passEmailScheduled"] is True
    assert len(result["passes"]) == 2
    assert result["passes"][0]["name"] == booking["visitor"]["fullName"]
    assert result["passes"][1]["name"] == booking["companions"][0]["fullName"]
    assert result["passes"][0]["qrToken"] != result["passes"][1]["qrToken"]
    check_pass_email(booking["visitor"]["email"], qr, pending=True, visitor_name=booking["visitor"]["fullName"])
    check_pass_email(booking["companions"][0]["email"], result["passes"][1]["qrToken"], pending=True,
                     visitor_name=booking["companions"][0]["fullName"])
    image_path = f"/v1/visits/{visit}/identity/1/government-id"
    http("GET", image_path, 200, security, template="/v1/visits/{id}/identity/{index}/{kind}", mime="image/jpeg")
    listing = http("GET", "/v1/visits/directory?branchId=branch-blr&search=" + code, 200, security)
    assert listing["rows"][0]["id"] == visit
    assert listing["rows"][0]["nationality"] == "GB"
    assert listing["rows"][0]["email"] == booking["visitor"]["email"]
    review = http("POST", "/v1/checkin/qr/review", 200, security, {"qrToken": qr})
    assert review["companions"][0]["email"] == booking["companions"][0]["email"]
    allocated = {**booking, "source": "PRE_REG", "approvalPolicy": "HOST_ONLY",
                 "assignedApproverId": "user-approver-blr"}
    http("POST", "/v1/visits", 422, host, {**allocated, "assignedApproverId": "user-sec-blr"})
    shared = http("POST", "/v1/visits", 201, host, allocated)["visit"]
    assert shared["status"] == "PENDING_APPROVAL"
    tracked = "/v1/approvals/pending?branchId=branch-blr&includeTracked=true"
    gate_queue = "/v1/approvals/gate-queue?branchId=branch-blr"
    http("GET", gate_queue, 403, host)
    assert http("GET", gate_queue, 200, security)[0]["visitId"] == shared["id"]
    assert http("GET", "/v1/visits/directory?branchId=branch-blr", 200, security)["rows"][0]["id"] == shared["id"]
    host_card = next(row for row in http("GET", tracked, 200, host) if row["visitId"] == shared["id"])
    approver_card = http("GET", tracked, 200, approver)[0]
    assert approver_card["visitId"] == shared["id"] and approver_card["canDecide"] is True
    assert host_card["approvalStage"] == "APPROVER" and host_card["canDecide"] is False
    assert all(host_card[field] == approver_card[field] for field in ("visitor", "email", "phone", "companions", "meeting"))
    route = f"/v1/approvals/{approver_card['id']}/decide"
    template = "/v1/approvals/{stepId}/decide"
    http("POST", route, 403, host, {"decision": "APPROVED"}, template)
    http("POST", f"/v1/approvals/visits/{visit}/remind", 202, security, template="/v1/approvals/visits/{visitId}/remind")
    pending = http("GET", "/v1/approvals/pending?branchId=branch-blr", 200, approver)
    assert pending[0]["visitId"] == visit
    assert http("GET", gate_queue, 200, security)[0]["visitId"] == visit
    assert http("POST", route, 200, approver, {"decision": "APPROVED"}, template)["visitApproved"] is True
    for bearer in (host, approver):
        resolved = next(row for row in http("GET", tracked, 200, bearer) if row["visitId"] == shared["id"])
        assert resolved["visitStatus"] == "APPROVED" and not resolved["canDecide"]
    step = pending[0]
    assert step["email"] == booking["visitor"]["email"]
    http("POST", f"/v1/approvals/{step['id']}/decide", 200, approver, {"decision": "APPROVED"}, "/v1/approvals/{stepId}/decide")
    check_pass_email(booking["visitor"]["email"], qr)
    date = (now + dt.timedelta(hours=5, minutes=30)).date().isoformat()
    dates = f"?from={date}&to={date}"
    http("GET", "/v1/approvals/history" + dates + "&branchId=branch-blr", 200, approver)
    http("POST", "/v1/checkin/qr", 200, security, {"qrToken": qr, "gateId": "gate-blr-main"})
    gate = "/v1/checkin/emergency/branch-blr"
    rows = http("GET", gate + "/presence", 200, security, template="/v1/checkin/emergency/{branchId}/presence")
    assert any(row["visit_id"] == visit for row in rows)
    http("POST", gate + f"/presence/{visit}/accounted", 200, security, {"accounted": True},
         "/v1/checkin/emergency/{branchId}/presence/{visitId}/accounted")
    http("POST", f"/v1/checkin/{visit}/checkout", 200, security, template="/v1/checkin/{visitId}/checkout")
    http("GET", gate + "/departures", 200, security, template="/v1/checkin/emergency/{branchId}/departures")
    prereg = http("POST", "/v1/visits", 201, host, {**booking, "source": "PRE_REG"})
    assert prereg["passEmailScheduled"] is True
    check_pass_email(booking["visitor"]["email"], prereg["qrToken"])
    assert any(row["visitId"] == prereg["visit"]["id"] and not row["canDecide"] for row in http("GET", tracked, 200, host))
    http("POST", "/v1/checkin/manual", 200, security, {"visitId": prereg["visit"]["id"], "gateId": "gate-blr-main"})
    profile_path = "/v1/visits/returning-profile"
    profile_input = {"branchId": "branch-blr", "email": booking["visitor"]["email"]}
    assert http("POST", profile_path, 200, host, profile_input)["profile"]["fullName"] == booking["visitor"]["fullName"]
    assert http("POST", profile_path, 200, host, {**profile_input, "email": f"missing-{code}@example.test"}) == {"profile": None}
    http("POST", profile_path, 403, host, {**profile_input, "branchId": "branch-nsk"})
    http("POST", profile_path, 403, security, profile_input)
    arrival = http("POST", "/v1/visits", 201, host, allocated)
    arrival_id = arrival["visit"]["id"]
    assert arrival["visit"]["status"] == "PENDING_APPROVAL"
    scan = http("POST", "/v1/checkin/qr/review", 200, security, {"qrToken": arrival["qrToken"]})
    assert scan["source"] == "PRE_REG" and scan["evidenceCount"] == 0
    endpoint = "/v1/checkin/qr/arrival"
    capture = {"qrToken": arrival["qrToken"], "gateId": "gate-blr-main", "identityEvidence": walk["identityEvidence"]}
    http("POST", "/v1/checkin/qr", 403, security, {"qrToken": arrival["qrToken"], "gateId": "gate-blr-main"})
    http("POST", "/v1/checkin/qr/pass", 403, security,
         {"qrToken": arrival["passes"][1]["qrToken"], "gateId": "gate-blr-main", "personIndex": 1})
    http("POST", endpoint, 403, host, capture)
    http("POST", endpoint, 403, security, {**capture, "gateId": "invalid-gate"})
    http("POST", endpoint, 403, security, {**capture, "qrToken": qr})
    # Group visits must be approved before entry: approve, then incomplete
    # identity evidence is the remaining blocker.
    arrival_card = next(row for row in http("GET", tracked, 200, approver) if row["visitId"] == arrival_id)
    http("POST", f"/v1/approvals/{arrival_card['id']}/decide", 200, approver,
         {"decision": "APPROVED"}, template="/v1/approvals/{stepId}/decide")
    printed = http("POST", "/v1/checkin/qr/pass", 200, security,
                   {"qrToken": arrival["passes"][1]["qrToken"], "gateId": "gate-blr-main", "personIndex": 1})
    assert booking["companions"][0]["fullName"] in printed["badgeHtml"]
    http("POST", endpoint, 422, security, {**capture, "identityEvidence": walk["identityEvidence"][:1]})
    assert http("POST", "/v1/checkin/qr/review", 200, security, {"qrToken": arrival["qrToken"]})["evidenceCount"] == 0
    active = http("POST", endpoint, 200, security, capture)
    assert active["status"] == "CHECKED_IN" and active["passEmailScheduled"]
    check_pass_email(booking["visitor"]["email"], active["qrToken"], active=True)
    http("POST", endpoint, 403, security, capture)
    for index in range(2):
        for kind in ("face", "government-id"):
            http("GET", f"/v1/visits/{arrival_id}/identity/{index}/{kind}", 200, security,
                 template="/v1/visits/{id}/identity/{index}/{kind}", mime="image/jpeg")
    for bearer in (host, approver):
        resolved = next(row for row in http("GET", tracked, 200, bearer) if row["visitId"] == arrival_id)
        assert resolved["visitStatus"] == "CHECKED_IN" and not resolved["canDecide"]
    rows = http("GET", gate + "/presence", 200, security, template="/v1/checkin/emergency/{branchId}/presence")
    assert rows[0]["visit_id"] == arrival_id
    http("POST", f"/v1/checkin/{arrival_id}/checkout", 200, security, template="/v1/checkin/{visitId}/checkout")
    for suffix, mime in (("activity", "application/json"), ("activity.csv", "text/csv"), ("activity.pdf", "application/pdf")):
        http("GET", "/v1/reports/branches/branch-blr/" + suffix + dates, 200, admin, template="/v1/reports/branches/{branchId}/" + suffix, mime=mime)
    delivery = http("POST", "/v1/reports/branches/branch-blr/daily/send", 200, admin, template="/v1/reports/branches/{branchId}/daily/send")
    assert delivery["sent"] is True
    http("POST", "/v1/auth/logout", 201, host, {"refreshToken": refreshed["refreshToken"]})
    http("GET", "/v1/auth/me", 401, host)
    http("POST", "/v1/auth/refresh", 401, data={"refreshToken": refreshed["refreshToken"]})
    first_tab = login(admin_email)
    second_tab = login(admin_email)
    assert first_tab["accessToken"] != second_tab["accessToken"]
    http("POST", "/v1/auth/logout", 201, first_tab["accessToken"], {"refreshToken": first_tab["refreshToken"]})
    http("GET", "/v1/auth/me", 401, first_tab["accessToken"])
    http("GET", "/v1/auth/me", 200, second_tab["accessToken"])
    http("POST", "/v1/auth/logout", 201, second_tab["accessToken"], {"refreshToken": second_tab["refreshToken"]})
    for role in ("admin", "super", "security", "reception", "approver"):
        access, refresh = users[role]["accessToken"], users[role]["refreshToken"]
        http("POST", "/v1/auth/logout", 201, access, {"refreshToken": refresh})
        http("GET", "/v1/auth/me", 401, access)

    missing = expected - covered
    assert not missing, f"Swagger operations not exercised: {sorted(missing)}"
    print(f"Verified {len(expected)} documented operations against the local stack")


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        print(error, file=sys.stderr)
        raise
