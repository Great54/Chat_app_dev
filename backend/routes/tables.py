"""Short-lived invitations. Presence comes from authenticated live sockets."""
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from bson import ObjectId
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from shared import api_router, db, get_current_user, notification_connections, effective_vip_tier


class Table(BaseModel):
    matchName: str = Field(min_length=1, max_length=100)
    gameType: Literal["higher_card", "dice_roll"]
    entryCoins: Literal[0, 10, 20, 50]


def serialize(row, host):
    return dict(id=str(row["_id"]), code=row["code"], matchName=row["matchName"],
                gameType=row["gameType"], entryCoins=row["entryCoins"],
                hostId=str(host["_id"]), hostName=host["displayName"],
                hostVipTier=effective_vip_tier(host), hostPhoto=host.get("photoUrl"),
                createdAtMs=int(row["created"].replace(tzinfo=timezone.utc).timestamp()*1000))


@api_router.post("/friendly-tables")
async def create_table(body: Table, user=Depends(get_current_user)):
    uid = user["_id"]
    if not notification_connections.get(uid):
        raise HTTPException(409, "Reconnect to live updates before hosting.")
    now = datetime.utcnow()
    row = dict(_id=ObjectId(uid), code="VIBEZ-"+secrets.token_hex(5).upper(),
               created=now, expires=now+timedelta(minutes=30), **body.model_dump())
    await db.friendly_tables.replace_one({"_id": row["_id"]}, row, upsert=True)
    return serialize(row, user)


@api_router.get("/friendly-tables")
async def list_tables(code: str | None = None, user=Depends(get_current_user)):
    active = [ObjectId(uid) for uid in notification_connections]
    query = {"_id": {"$in": active}, "expires": {"$gt": datetime.utcnow()}}
    if code:
        query["code"] = code.upper()
    rows = await db.friendly_tables.find(query).sort("created", -1).limit(100).to_list(100)
    hosts = {u["_id"]: u async for u in db.users.find({"_id": {"$in": [r["_id"] for r in rows]}})}
    return [serialize(row, hosts[row["_id"]]) for row in rows if row["_id"] in hosts
            and notification_connections.get(str(row["_id"]))]
