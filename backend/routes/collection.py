"""Account inventory, equipment and single-use transfers of expiring items."""
import time
from datetime import datetime, timezone
from uuid import uuid4

from bson import ObjectId
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from shared import api_router, db, get_current_user
from routes.arena_inventory import BOXES, COMPANIONS, ITEM_LIFETIME_MS, owned_companions

ITEMS = {item for box in BOXES.values() for item in box["items"]}


class Equipment(BaseModel):
    featuredCharm: str | None = None
    charmInlays: dict[str, str] = Field(default_factory=dict)


class Copy(BaseModel):
    copyId: str = Field(min_length=1, max_length=150)
    itemId: str
    expiresAt: int


class LegacyCollection(Equipment):
    charms: list[str]
    inlays: list[Copy]


class Transfer(BaseModel):
    recipientId: str
    charmId: str
    itemCopyId: str


async def peer(uid, target):
    if uid == target or not ObjectId.is_valid(target):
        raise HTTPException(400, "Choose another account.")
    other = await db.users.find_one({"_id": ObjectId(target)})
    if not other:
        raise HTTPException(404, "Account not found.")
    if await db.user_blocks.find_one({"$or": [
        {"blockerId": uid, "blockedId": target}, {"blockerId": target, "blockedId": uid}
    ]}) or uid in (other.get("blockedUserIds") or []):
        raise HTTPException(403, "Interaction unavailable.")
    return other


async def inventory(account):
    uid = str(account["_id"])
    now = int(time.time() * 1000)
    saved = await db.equipment.find_one({"_id": uid}) or {}
    charms = sorted(set(owned_companions(account)) | set(saved.get("legacyCharms", [])))
    copies = {c["copyId"]: c for c in saved.get("legacyCopies", [])}
    for receipt in account.get("arenaChestReceipts", []):
        copies.update({c["copyId"]: c for c in receipt["copies"]})
    copies.update({c["copyId"]: c for c in account.get("activeCopies", [])})
    async for gift in db.companion_gifts.find({"recipientId": uid, "expiresAt": {"$gt": now}}):
        copies[gift["id"]] = dict(copyId=gift["id"], itemId=gift["itemId"], expiresAt=gift["expiresAt"])
    async for row in db.gift_history.find({"owner": uid, "gift.senderId": uid}):
        copies.pop(row["gift"].get("itemCopyId"), None)
    async for gift in db.companion_gifts.find({"senderId": uid}):
        copies.pop(gift["itemCopyId"], None)
    active = [c for c in copies.values() if c["expiresAt"] > now]
    items = {c["itemId"] for c in active}
    equipped = {k: v for k, v in saved.get("charmInlays", {}).items() if k in charms and v in items}
    return dict(charms=charms, inlays=active, charmInlays=equipped, featuredCharm=saved.get("featuredCharm"))


@api_router.get("/equipment")
async def read_equipment(account=Depends(get_current_user)):
    return await inventory(account)


@api_router.get("/equipment/{uid}")
async def public_equipment(uid: str, account=Depends(get_current_user)):
    other = await peer(account["_id"], uid)
    data = await inventory(other)
    charm = data["featuredCharm"]
    item = data["charmInlays"].get(charm)
    visible = [dict(c, copyId="equipped") for c in data["inlays"] if c["itemId"] == item]
    return dict(featuredCharm=charm, charms=[charm] if charm else [],
                charmInlays={charm: item} if item else {}, inlays=visible)


@api_router.post("/equipment")
async def equip(body: Equipment, account=Depends(get_current_user)):
    current = await inventory(account)
    charms = current["charms"]
    items = {c["itemId"] for c in current["inlays"]}
    if (body.featuredCharm and body.featuredCharm not in charms) or any(
        k not in charms or v not in items for k, v in body.charmInlays.items()
    ):
        raise HTTPException(409, "Refresh your collection before equipping this item.")
    await db.equipment.update_one({"_id": account["_id"]}, {"$set": body.model_dump()}, upsert=True)
    return await inventory(account)


@api_router.get("/companion-gifts")
async def gifts(account=Depends(get_current_user)):
    uid = account["_id"]
    history = [r["gift"] async for r in db.gift_history.find({"owner": uid})]
    return history + await db.companion_gifts.find({"$or": [
        {"senderId": uid}, {"recipientId": uid}
    ]}, {"_id": 0, "archiveOwner": 0}).sort("sentAt", 1).to_list(None)


@api_router.post("/companion-gifts")
async def give(body: Transfer, account=Depends(get_current_user)):
    uid = account["_id"]
    other = await peer(uid, body.recipientId)
    if body.charmId != (await inventory(other))["featuredCharm"]:
        raise HTTPException(409, "Their featured companion changed.")
    copy = next((c for c in (await inventory(account))["inlays"] if c["copyId"] == body.itemCopyId), None)
    if not copy:
        raise HTTPException(409, "This item is no longer available.")
    gift = dict(id=uuid4().hex, senderId=uid, senderName=account["displayName"],
                sentAt=datetime.now(timezone.utc).isoformat(), itemId=copy["itemId"],
                expiresAt=copy["expiresAt"], **body.model_dump())
    # One immutable record both consumes the old copy and creates the new one.
    try:
        await db.companion_gifts.insert_one({"_id": uid + ":" + body.itemCopyId, **gift})
    except DuplicateKeyError:
        raise HTTPException(409, "Already transferred.")
    return gift
