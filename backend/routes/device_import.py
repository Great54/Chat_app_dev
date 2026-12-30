"""Retryable legacy import. Never deliver client-provided history as new activity."""
import time

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from shared import api_router, db, get_current_user
from routes.collection import LegacyCollection, ITEMS, COMPANIONS, ITEM_LIFETIME_MS


class History(BaseModel):
    collection: LegacyCollection | None = None
    gifts: list[dict] = Field(default_factory=list)
    messages: list[dict] = Field(default_factory=list)
    posts: list[dict] = Field(default_factory=list)


@api_router.post("/device-import")
async def migrate(body: History, account=Depends(get_current_user)):
    uid = account["_id"]
    for message in body.messages:
        message = {key: message[key] for key in ("id", "from", "to", "sentAt", "read", "text")}
        if uid not in (message["from"]["id"], message["to"]["id"]):
            raise HTTPException(403)
        await db.private_messages.update_one({"_id": uid + ":" + message["id"]},
            {"$setOnInsert": {**message, "participants": [uid]}}, upsert=True)
    for gift in body.gifts:
        if uid not in (gift["senderId"], gift["recipientId"]):
            raise HTTPException(403)
        await db.gift_history.update_one({"_id": uid + ":" + gift["id"]},
            {"$setOnInsert": {"owner": uid, "gift": gift}}, upsert=True)
    for post in body.posts:
        liked = bool(post.get("likedByMe"))
        if not isinstance(post.get("id"), str):
            raise HTTPException(422, "Invalid legacy post.")
        await db.local_boards.update_one({"owner": uid, "post.id": post["id"]},
            {"$setOnInsert": {"post": post, "likes": [uid] if liked else [],
                              "baseLikes": max(0, post.get("likesCount", 0) - int(liked)),
                              "reports": {uid: post.get("reportReason")} if post.get("isReportedByMe") else {}}},
            upsert=True)
    old = body.collection
    if old:
        now = int(time.time() * 1000)
        charms = list(set(old.charms) & COMPANIONS)
        copies = [c.model_dump() for c in old.inlays if c.itemId in ITEMS and now < c.expiresAt <= now + ITEM_LIFETIME_MS]
        await db.equipment.update_one({"_id": uid}, {"$setOnInsert": {
            "featuredCharm": old.featuredCharm if old.featuredCharm in charms else None,
            "charmInlays": {k: v for k, v in old.charmInlays.items() if k in charms and v in ITEMS},
        }, "$addToSet": {"legacyCharms": {"$each": charms}, "legacyCopies": {"$each": copies}}}, upsert=True)
    return {"ok": True}
