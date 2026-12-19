"""Account-owned companion rewards and the authoritative Nightfall inventory."""
from datetime import datetime, timezone
import json
from pathlib import Path
import secrets
import time
from uuid import uuid4

from bson import ObjectId
from fastapi import Depends, HTTPException
from pydantic import BaseModel

from server import api_router, db, get_current_user

BOXES = {box["id"]: box for box in json.loads(
    (Path(__file__).resolve().parents[1] / "shop-catalog.json").read_text()
)}
COMPANIONS = {companion for box in BOXES.values() for companion in box["charms"]}
ITEM_LIFETIME_MS = 86_400_000


class OpenChest(BaseModel):
    requestId: str


def owned_companions(account):
    return [item for item in account.get("arenaCompanions", []) if item in COMPANIONS]


def spin_day():
    now = datetime.now(timezone.utc)
    return f"{now.year}-{now.month}-{now.day}"


@api_router.post("/shop/daily-spin")
async def daily_spin(account: dict = Depends(get_current_user)):
    from pymongo import ReturnDocument

    day = spin_day()
    amount = secrets.choice((10, 15, 25, 40, 60, 100, 150, 250))
    updated = await db.users.find_one_and_update(
        {"_id": ObjectId(account["_id"]), "arenaSpinDay": {"$ne": day}},
        {"$set": {"arenaSpinDay": day}, "$inc": {"coins": amount}},
        return_document=ReturnDocument.AFTER,
        projection={"coins": 1},
    )
    if not updated:
        raise HTTPException(409, "Come back tomorrow for more spins.")
    return {"coins": updated["coins"], "prize": amount, "day": day}


@api_router.get("/shop/arena-inventory")
async def arena_inventory(account: dict = Depends(get_current_user)):
    return {"charms": owned_companions(account), "coins": account.get("coins", 0), "spinDay": account.get("arenaSpinDay")}


@api_router.post("/shop/chests/{box_id}/open")
async def buy_chest(box_id: str, request: OpenChest, account: dict = Depends(get_current_user)):
    box = BOXES.get(box_id)
    if box is None:
        raise HTTPException(404, "Mystery box not found.")
    if not 12 <= len(request.requestId) <= 64 or not request.requestId.replace("-", "").isalnum():
        raise HTTPException(422, "Invalid purchase ID.")
    account_id = ObjectId(account["_id"])
    for _ in range(4):
        record = await db.users.find_one({"_id": account_id})
        if record is None:
            raise HTTPException(401, "Account not found.")
        previous = record.get("arenaChestReceipts", [])
        receipt = next((row for row in previous if row["id"] == request.requestId), None)
        if receipt:
            return {**receipt, "charms": owned_companions(record), "coins": record.get("coins", 0)}
        coins = record.get("coins", 0)
        if coins < box["price"]:
            raise HTTPException(409, "You don’t have enough account coins to open this box.")

        charms = owned_companions(record)
        rewards = []
        copies = []
        payout = 0
        for _ in range(secrets.randbelow(3) + 1):
            roll = secrets.randbelow(100)
            if roll < 45:
                item = secrets.choice(box["charms"])
                if item in charms:
                    rewards.append({"kind": "coins", "amount": box["coins"], "duplicate": item})
                    payout += box["coins"]
                else:
                    charms.append(item)
                    rewards.append({"kind": "charm", "id": item})
            elif roll < 75:
                item = secrets.choice(box["items"])
                rewards.append({"kind": "item", "id": item})
                copies.append({"copyId": uuid4().hex, "itemId": item,
                               "expiresAt": int(time.time() * 1000) + ITEM_LIFETIME_MS})
            else:
                rewards.append({"kind": "coins", "amount": box["coins"]})
                payout += box["coins"]
        version = record.get("arenaChestVersion")
        receipt = {"id": request.requestId, "boxName": box["name"], "rewards": rewards, "copies": copies}
        balance = coins - box["price"] + payout
        match = {"_id": account_id, "arenaChestVersion": version, "coins": coins}
        if "coins" not in record:
            match["coins"] = {"$exists": False}
        updated = await db.users.update_one(match, {"$set": {
            "arenaChestVersion": (version or 0) + 1,
            "arenaCompanions": charms,
            "arenaChestReceipts": [*previous[-39:], receipt],
            "coins": balance,
        }})
        if updated.modified_count:
            return {**receipt, "charms": charms, "coins": balance}
    raise HTTPException(409, "The shop is busy. Try again.")
