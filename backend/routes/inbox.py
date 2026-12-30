from shared import (
    Any,
    BaseModel,
    Depends,
    Dict,
    DirectMessage,
    DirectMessageResponse,
    HTTPException,
    ObjectId,
    Optional,
    api_router,
    create_notification,
    datetime,
    db,
    get_current_user,
)

# ==================== PRIVATE MESSAGING ROUTES ====================

@api_router.post("/messages/direct/send")
async def send_direct_message(message_data: DirectMessage, current_user: dict = Depends(get_current_user)):
    """Send a private message to another user"""
    sender_id = str(current_user["_id"])
    if not ObjectId.is_valid(message_data.receiverId):
        raise HTTPException(status_code=400, detail="Invalid user id")
    receiver_id = str(ObjectId(message_data.receiverId))
    if sender_id == receiver_id:
        raise HTTPException(status_code=400, detail="Cannot send message to yourself")

    # Verify receiver exists
    receiver = await db.users.find_one({"_id": ObjectId(receiver_id)})
    if not receiver:
        raise HTTPException(status_code=404, detail="User not found")

    # Create direct message
    dm_doc = {
        "senderId": sender_id,
        "senderName": current_user["displayName"],
        "senderPhoto": current_user.get("photoUrl"),
        "receiverId": receiver_id,
        "messageText": message_data.messageText,
        "createdAt": datetime.utcnow(),
        "readStatus": False
    }

    result = await db.direct_messages.insert_one(dm_doc)

    # Create notification for receiver
    await create_notification({
        "userId": receiver_id,
        "title": "New Message",
        "body": f"{current_user['displayName']} sent you a message",
        "type": "direct_message",
        "relatedUserId": sender_id,
        "createdAt": datetime.utcnow(),
        "readStatus": False
    })

    return DirectMessageResponse(
        id=str(result.inserted_id),
        senderId=sender_id,
        senderName=current_user["displayName"],
        senderPhoto=current_user.get("photoUrl"),
        receiverId=receiver_id,
        messageText=message_data.messageText,
        createdAt=dm_doc["createdAt"],
        readStatus=False
    )

@api_router.get("/messages/direct/{user_id}")
async def get_direct_messages(user_id: str, current_user: dict = Depends(get_current_user), limit: int = 50):
    """Get conversation with a specific user"""
    current_user_id = str(current_user["_id"])

    # Get all messages between the two users
    messages = await db.direct_messages.find({
        "$or": [
            {"senderId": current_user_id, "receiverId": user_id},
            {"senderId": user_id, "receiverId": current_user_id}
        ]
    }).sort("createdAt", -1).limit(limit).to_list(limit)

    messages.reverse()

    # Mark messages as read if they're directed to current user
    await db.direct_messages.update_many(
        {"senderId": user_id, "receiverId": current_user_id, "readStatus": False},
        {"$set": {"readStatus": True}}
    )

    # Load other user's customizations once
    other_user = None
    try:
        other_user = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        pass
    other_pm_color = other_user.get("pmBoxColor") if other_user else None
    other_chat_color = other_user.get("chatColor") if other_user else None
    other_username_color = other_user.get("usernameColor") if other_user else None
    self_pm_color = current_user.get("pmBoxColor")
    self_chat_color = current_user.get("chatColor")
    self_username_color = current_user.get("usernameColor")

    result = []
    for msg in messages:
        is_self = msg["senderId"] == current_user_id
        result.append({
            "id": str(msg["_id"]),
            "senderId": msg["senderId"],
            "senderName": msg["senderName"],
            "senderPhoto": msg.get("senderPhoto"),
            "receiverId": msg["receiverId"],
            "messageText": msg["messageText"],
            "createdAt": msg["createdAt"],
            "readStatus": msg.get("readStatus", False),
            "senderPmBoxColor": self_pm_color if is_self else other_pm_color,
            "senderChatColor": self_chat_color if is_self else other_chat_color,
            "senderUsernameColor": self_username_color if is_self else other_username_color,
        })
    return result

@api_router.get("/messages/direct/conversations/list")
async def get_conversations(current_user: dict = Depends(get_current_user)):
    """Get list of all conversations (most recent first) with unread counts"""
    current_user_id = str(current_user["_id"])

    # Get unique users we've messaged
    pipeline = [
        {
            "$match": {
                "$or": [
                    {"senderId": current_user_id},
                    {"receiverId": current_user_id}
                ]
            }
        },
        {
            "$group": {
                "_id": {
                    "$cond": [
                        {"$eq": ["$senderId", current_user_id]},
                        "$receiverId",
                        "$senderId"
                    ]
                },
                "lastMessage": {"$max": "$createdAt"},
                "lastMessageText": {"$last": "$messageText"},
                "unreadCount": {
                    "$sum": {
                        "$cond": [
                            {
                                "$and": [
                                    {"$eq": ["$receiverId", current_user_id]},
                                    {"$eq": ["$readStatus", False]}
                                ]
                            },
                            1,
                            0
                        ]
                    }
                }
            }
        },
        {"$sort": {"lastMessage": -1}}
    ]

    conversations = await db.direct_messages.aggregate(pipeline).to_list(None)

    # Enrich with user details
    enriched = []
    for conv in conversations:
        user = await db.users.find_one({"_id": ObjectId(conv["_id"])})
        if user:
            enriched.append({
                "userId": str(user["_id"]),
                "username": user["username"],
                "displayName": user["displayName"],
                "photoUrl": user.get("photoUrl"),
                "lastMessage": conv.get("lastMessageText", ""),
                "lastMessageTime": conv.get("lastMessage"),
                "unreadCount": conv.get("unreadCount", 0),
                "onlineStatus": user.get("onlineStatus", False)
            })

    return enriched


@api_router.get("/messages/direct/unread/total")
async def get_dm_unread_total(current_user: dict = Depends(get_current_user)):
    """Total number of unread direct messages addressed to the current user."""
    me_id = str(current_user["_id"])
    count = await db.direct_messages.count_documents({
        "receiverId": me_id,
        "readStatus": False,
    })
    return {"unreadCount": count}


@api_router.delete("/messages/direct/conversation/{user_id}")
async def delete_dm_conversation(user_id: str, current_user: dict = Depends(get_current_user)):
    """Delete the entire DM conversation between current user and `user_id`
    for the current user (hard delete is fine here as both ends share the row;
    we delete all rows between the two)."""
    me_id = str(current_user["_id"])
    result = await db.direct_messages.delete_many({
        "$or": [
            {"senderId": me_id, "receiverId": user_id},
            {"senderId": user_id, "receiverId": me_id},
        ]
    })
    return {"deleted": result.deleted_count}


class DmSettings(BaseModel):
    allowMessagesFrom: Optional[str] = None  # "everyone" | "friends" | "nobody"
    notificationsEnabled: Optional[bool] = None


@api_router.get("/users/me/dm-settings")
async def get_dm_settings(current_user: dict = Depends(get_current_user)):
    return {
        "allowMessagesFrom": current_user.get("allowMessagesFrom", "everyone"),
        "notificationsEnabled": bool(current_user.get("dmNotificationsEnabled", True)),
        "blockedUserIds": current_user.get("blockedUserIds", []) or [],
    }


@api_router.put("/users/me/dm-settings")
async def update_dm_settings(payload: DmSettings, current_user: dict = Depends(get_current_user)):
    update: Dict[str, Any] = {}
    if payload.allowMessagesFrom in {"everyone", "friends", "nobody"}:
        update["allowMessagesFrom"] = payload.allowMessagesFrom
    if payload.notificationsEnabled is not None:
        update["dmNotificationsEnabled"] = bool(payload.notificationsEnabled)
    if update:
        await db.users.update_one({"_id": ObjectId(current_user["_id"])}, {"$set": update})
    return {"ok": True, **update}
