"""Shared boards and private conversations for the Vite client."""
import time
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from shared import api_router, db, get_current_user
from routes.collection import peer


class Message(BaseModel):
    to: str
    text: str = Field(min_length=1, max_length=8000)


class Read(BaseModel):
    readIds: list[str]


def contact(user):
    return dict(id=str(user["_id"]), name=user["displayName"], photoUrl=user.get("photoUrl") or "")


@api_router.get("/private-messages")
async def messages(account=Depends(get_current_user)):
    return await db.private_messages.find({"participants": account["_id"]},
        {"_id": 0, "participants": 0}).sort("sentAt", 1).to_list(None)


@api_router.post("/private-messages")
async def send(body: Message | Read, account=Depends(get_current_user)):
    uid = account["_id"]
    if isinstance(body, Read):
        await db.private_messages.update_many(
            {"participants": uid, "to.id": uid, "id": {"$in": body.readIds}}, {"$set": {"read": True}})
        return {"ok": True}
    target = await peer(uid, body.to)
    message = {"id": uuid4().hex, "from": contact(account), "to": contact(target),
               "sentAt": int(time.time() * 1000), "text": body.text, "read": False}
    await db.private_messages.insert_one({"participants": [uid, body.to], **message})
    return message


class BoardAction(BaseModel):
    action: Literal["create", "comment", "like", "unlike", "report"]
    id: str
    roomId: str = ""
    roomName: str = Field(default="", max_length=120)
    imageBase64: str | None = Field(default=None, max_length=6000000)
    text: str = Field(default="", max_length=10000)


@api_router.get("/boards")
async def boards(account=Depends(get_current_user)):
    uid = account["_id"]
    result = []
    async for row in db.local_boards.find({"owner": {"$in": [None, uid]}}).sort("_id", -1):
        post = row["post"]
        likes = row.get("likes", [])
        reason = row.get("reports", {}).get(uid)
        result.append({**post, "likedByMe": uid in likes, "likesCount": row.get("baseLikes", 0) + len(likes),
                       "isReportedByMe": bool(reason), "reportReason": reason})
    return result


@api_router.post("/boards")
async def write_board(body: BoardAction, account=Depends(get_current_user)):
    uid = account["_id"]
    author = dict(authorId=uid, authorVipTier=account.get("vipTier"), text=body.text.strip(),
                  createdAt=datetime.now(timezone.utc).isoformat())
    if body.action == "create":
        if not body.roomId or not (body.text.strip() or body.imageBase64):
            raise HTTPException(422, "A room and content are required.")
        post = dict(**author, id=uuid4().hex, authorUsername=account["username"],
                    authorDisplayName=account["displayName"], authorPhotoUrl=account.get("photoUrl") or "",
                    roomId=body.roomId, roomName=body.roomName, imageBase64=body.imageBase64, comments=[])
        await db.local_boards.insert_one({"post": post, "likes": []})
    else:
        if body.action == "comment":
            comment = dict(**author, id=uuid4().hex, postId=body.id, authorName=account["displayName"],
                           authorPhoto=account.get("photoUrl") or "")
            update = {"$push": {"post.comments": comment}}
        elif body.action == "report":
            update = {"$set": {"reports." + uid: body.text}}
        else:
            update = {"$addToSet" if body.action == "like" else "$pull": {"likes": uid}}
        result = await db.local_boards.update_one({"post.id": body.id, "owner": {"$in": [None, uid]}}, update)
        if not result.matched_count:
            raise HTTPException(404, "Post unavailable.")
    return {"ok": True}
