"""Admin page with the user count, stored in MongoDB."""
import hmac
import logging
import os
from datetime import datetime, timedelta, timezone

from flask import redirect, render_template, request, session

MONGODB_URL = os.getenv("MONGODB_URL", "").strip()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()
IST = timezone(timedelta(hours=5, minutes=30))
_users = None


def users():
    global _users
    if _users is None and MONGODB_URL:
        from pymongo import MongoClient
        client = MongoClient(MONGODB_URL, serverSelectionTimeoutMS=4000, tz_aware=True)
        _users = client["evasong"]["users"]
    return _users


def record_visit(visitor):
    try:
        collection = users()
        if collection is None:
            return
        now = datetime.now(timezone.utc)
        collection.update_one({"_id": visitor},
                              {"$setOnInsert": {"first_seen": now}, "$set": {"last_seen": now}, "$inc": {"visits": 1}},
                              upsert=True)
    except Exception as error:  # counting must never break the site; the URL is never logged
        logging.warning("MongoDB write failed: %s", type(error).__name__)


def stats():
    collection = users()
    today = datetime.now(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    return [
        ("Total users", collection.count_documents({})),
        ("New today", collection.count_documents({"first_seen": {"$gte": today}})),
        ("Active today", collection.count_documents({"last_seen": {"$gte": today}})),
        ("Active in last 7 days", collection.count_documents({"last_seen": {"$gte": today - timedelta(days=6)}})),
    ]


def admin_pages(app, allowed):
    def page(error="", status=200, numbers=None):
        response = app.make_response((render_template(
            "admin.html", error=error, numbers=numbers, logged_in=session.get("admin", False)), status))
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/admin")
    def admin():
        if not ADMIN_PASSWORD:
            return page("Set ADMIN_PASSWORD on the server, then redeploy.", 503)
        if not session.get("admin"):
            return page()
        if not MONGODB_URL:
            return page("Set MONGODB_URL on the server, then redeploy.")
        try:
            return page(numbers=stats())
        except Exception as error:
            logging.warning("MongoDB read failed: %s", type(error).__name__)
            return page("Could not reach MongoDB. Check MONGODB_URL and Atlas network access.", 503)

    @app.post("/admin")
    def admin_login():
        ip = request.headers.get("X-Forwarded-For", request.remote_addr or "").split(",")[-1].strip()
        if not allowed(("login", ip), 5, 600):
            return page("Too many tries. Wait 10 minutes.", 429)
        if not (ADMIN_PASSWORD and hmac.compare_digest(
                request.form.get("password", "").strip().encode(), ADMIN_PASSWORD.encode())):
            return page("Wrong password.", 401)
        session.permanent = True
        session["admin"] = True
        return redirect("/admin", 303)

    @app.post("/admin/logout")
    def admin_logout():
        session.clear()
        return redirect("/admin", 303)
