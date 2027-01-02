"""Saves a signed-in user's library in MongoDB, so it follows their Google account."""
import hashlib
import json
import logging
import os
from datetime import datetime, timezone

from flask import jsonify, request
from itsdangerous import BadData, URLSafeTimedSerializer

import admin

MAX_BYTES = 3 * 1024 * 1024
TOKEN_SECONDS = 90 * 86400
FIELDS = {"liked": list, "history": list, "follows": list, "playlists": list, "langs": list,
          "stats": dict, "profile": dict, "played": int}
# Must survive restarts, or everyone would have to sign in again after each deploy.
_secret = os.getenv("SECRET_KEY") or admin.MONGODB_URL
_signer = URLSafeTimedSerializer(hashlib.sha256(_secret.encode()).hexdigest(), salt="sync") if _secret else None


def make_token(google_id):
    return _signer.dumps(google_id) if _signer and google_id else ""


def library():
    users = admin.users()
    return None if users is None else users.database["library"]


def current_user():
    header = request.headers.get("Authorization", "")
    if not (_signer and header.startswith("Bearer ")):
        return None
    try:
        return _signer.loads(header[7:], max_age=TOKEN_SECONDS)
    except BadData:
        return None


def sync_pages(app, allowed):
    @app.route("/api/sync", methods=["GET", "POST", "DELETE"])
    def sync():
        if not admin.MONGODB_URL:
            return jsonify(error="not set up"), 503
        user = current_user()
        if not user:
            return jsonify(error="sign in again"), 401
        if not allowed(("sync", user), 120, 60):
            return jsonify(error="slow down"), 429
        try:
            store = library()
            if request.method == "DELETE":
                store.delete_one({"_id": user})
                return "", 204
            if request.method == "GET":
                return current(store, user)
            request.max_content_length = MAX_BYTES  # larger than the site-wide limit
            body = request.get_json(silent=True)
            body = body if isinstance(body, dict) else {}
            data, rev = body.get("data"), body.get("rev")
            if not isinstance(data, dict) or type(rev) is not int or rev < 0:
                return jsonify(error="invalid"), 400
            data = {k: v for k, v in data.items() if k in FIELDS and isinstance(v, FIELDS[k])}
            # Stored as text: artist names are used as keys and may contain dots.
            record = {"data": json.dumps(data), "rev": rev + 1, "updated": datetime.now(timezone.utc)}
            if store.update_one({"_id": user, "rev": rev}, {"$set": record}).matched_count:
                return jsonify(rev=rev + 1)
            if rev == 0 and store.find_one({"_id": user}) is None:
                store.insert_one({"_id": user, **record})
                return jsonify(rev=1)
            return current(store, user, 409)  # another device saved first
        except Exception as error:
            if getattr(error, "code", None) == 413:
                return jsonify(error="too large"), 413
            logging.warning("Library sync failed: %s", type(error).__name__)
            return jsonify(error="unreachable"), 503

    def current(store, user, status=200):
        found = store.find_one({"_id": user}) or {}
        response = jsonify(rev=found.get("rev", 0), data=json.loads(found.get("data") or "null"))
        response.headers["Cache-Control"] = "no-store"
        return response, status
