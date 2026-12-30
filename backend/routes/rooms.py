from shared import (
    Depends,
    Dict,
    HTTPException,
    MessageCreate,
    ObjectId,
    Room,
    api_router,
    datetime,
    db,
    effective_vip_tier,
    get_current_user,
    get_tier_config,
    manager,
    timedelta,
)

# ==================== ROOM ROUTES ====================

def connected_ids(room_id):
    return {socket.state.account_id for socket in manager.active_connections.get(str(room_id), [])}


@api_router.get("/rooms")
async def get_rooms():
    rooms = await db.rooms.find().to_list(100)
    return [
        Room(
            id=str(room["_id"]),
            roomName=room["roomName"],
            roomCategory=room["roomCategory"],
            roomDescription=room["roomDescription"],
            roomBanner=room.get("roomBanner"),
            roomBackground=room.get("roomBackground"),
            maxCapacity=room.get("maxCapacity", 36),
            currentUserCount=len(connected_ids(room["_id"])),
            createdBy=room["createdBy"],
            createdAt=room["createdAt"]
        ) for room in rooms
    ]


@api_router.post("/rooms/{room_id}/favorite")
async def toggle_favorite_room(room_id: str, current_user: dict = Depends(get_current_user)):
    """Toggle room in current user's favorites list."""
    room = await db.rooms.find_one({"_id": ObjectId(room_id)})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    favorites = current_user.get("favoriteRoomIds", []) or []
    if room_id in favorites:
        favorites = [r for r in favorites if r != room_id]
        is_favorite = False
    else:
        favorites = favorites + [room_id]
        is_favorite = True
    await db.users.update_one(
        {"_id": current_user["_id"]},
        {"$set": {"favoriteRoomIds": favorites}},
    )
    return {"isFavorite": is_favorite, "favoriteRoomIds": favorites}


@api_router.get("/users/me/favorites")
async def get_my_favorite_rooms(current_user: dict = Depends(get_current_user)):
    """Return the list of room ids the current user has favorited."""
    return {"favoriteRoomIds": current_user.get("favoriteRoomIds", []) or []}

@api_router.post("/rooms/{room_id}/join")
async def join_room(room_id: str, current_user: dict = Depends(get_current_user)):
    room = await db.rooms.find_one({"_id": ObjectId(room_id)})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Check capacity
    current_count = len(connected_ids(room["_id"]))
    if current_count >= room.get("maxCapacity", 36):
        raise HTTPException(status_code=400, detail="Room is full")

    # Leave current room if in one
    current_room_id = current_user.get("currentRoomId")
    if current_room_id:
        await leave_room_helper(current_room_id, str(current_user["_id"]))

    # Join new room
    user_id = str(current_user["_id"])

    # Add to room_members
    await db.room_members.update_one(
        {"userId": user_id, "roomId": room_id},
        {"$set": {
            "userId": user_id,
            "roomId": room_id,
            "joinedAt": datetime.utcnow(),
            "username": current_user["username"],
            "profilePhoto": current_user.get("photoUrl"),
            "level": current_user.get("level", 0),
            "onlineStatus": True
        }},
        upsert=True
    )

    # Update room count
    await db.rooms.update_one(
        {"_id": ObjectId(room_id)},
        {"$inc": {"currentUserCount": 1}}
    )

    # Update user's current room + track last visited room
    await db.users.update_one(
        {"_id": ObjectId(current_user["_id"])},
        {"$set": {"currentRoomId": room_id, "lastRoomId": room_id}}
    )

    # Broadcast room update
    await manager.broadcast(room_id, {
        "type": "user_joined",
        "userId": user_id,
        "username": current_user["username"]
    })

    # Elite priority welcome — broadcast a separate, non-blocking welcome event
    tier = current_user.get("vipTier")
    tier_cfg = get_tier_config(tier)
    if tier_cfg and tier_cfg.get("priorityWelcome"):
        welcome_doc = {
            "roomId": room_id,
            "tier": tier,
            "tierLabel": tier_cfg["label"],
            "userId": user_id,
            "username": current_user["username"],
            "displayName": current_user.get("displayName") or current_user["username"],
            "photoUrl": current_user.get("photoUrl"),
            "vipBadgeId": current_user.get("vipBadgeId"),
            "auraType": current_user.get("auraType"),
            "auraColor": current_user.get("auraColor"),
            "usernameColor": current_user.get("usernameColor"),
            "message": tier_cfg.get("welcomeMessage", ""),
            "durationMs": 4000,
            "createdAt": datetime.utcnow(),
        }
        await db.elite_welcomes.insert_one(welcome_doc)
        # Best-effort WS broadcast (in case other clients subscribe later)
        await manager.broadcast(room_id, {
            "type": "vip_priority_welcome",
            **{k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in welcome_doc.items() if k != "_id"},
        })

    return {"message": "Joined room successfully"}

async def leave_room_helper(room_id: str, user_id: str):
    """Helper function to leave a room (only decrements if user was actually in room)"""
    # Only proceed if user is actually a member
    result = await db.room_members.delete_one({"userId": user_id, "roomId": room_id})

    if result.deleted_count > 0:
        # Decrement count but never below 0
        await db.rooms.update_one(
            {"_id": ObjectId(room_id), "currentUserCount": {"$gt": 0}},
            {"$inc": {"currentUserCount": -1}}
        )

        # Broadcast room update
        await manager.broadcast(room_id, {
            "type": "user_left",
            "userId": user_id
        })

@api_router.post("/rooms/{room_id}/leave")
async def leave_room(room_id: str, current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])
    await leave_room_helper(room_id, user_id)

    # Update user's current room (keep lastRoomId so they can be auto-rejoined on next login)
    await db.users.update_one(
        {"_id": ObjectId(current_user["_id"]), "currentRoomId": room_id},
        {"$set": {"currentRoomId": None, "lastRoomId": room_id}}
    )

    return {"message": "Left room successfully"}

@api_router.post("/rooms/auto-join")
async def auto_join_room(current_user: dict = Depends(get_current_user)):
    """Auto-join the user into a room:
    1. Try last visited room (if not full)
    2. Else try World Vibez
    3. Else first available non-full room
    Returns: { roomId, roomName, wasResumed: bool }
    """
    user_id = str(current_user["_id"])
    last_room_id = current_user.get("lastRoomId")

    candidate = None
    was_resumed = False

    # 1. Last room
    if last_room_id and ObjectId.is_valid(str(last_room_id)):
        room = await db.rooms.find_one({"_id": ObjectId(last_room_id)})
        if room and len(connected_ids(room["_id"])) < room.get("maxCapacity", 36):
            candidate = room
            was_resumed = True

    # 2. World Vibez
    if not candidate:
        room = await db.rooms.find_one({"roomName": "World Vibez"})
        if room and len(connected_ids(room["_id"])) < room.get("maxCapacity", 36):
            candidate = room

    # 3. Any non-full room
    if not candidate:
        all_rooms = await db.rooms.find().to_list(100)
        for r in all_rooms:
            if len(connected_ids(r["_id"])) < r.get("maxCapacity", 36):
                candidate = r
                break

    if not candidate:
        raise HTTPException(status_code=503, detail="All rooms are full. Try again later.")

    room_id = str(candidate["_id"])

    # Leave current room if user is in one (different from candidate)
    current_room_id = current_user.get("currentRoomId")
    if current_room_id and current_room_id != room_id:
        await leave_room_helper(current_room_id, user_id)

    # Join the candidate room (skip if already member)
    existing = await db.room_members.find_one({"userId": user_id, "roomId": room_id})
    if not existing:
        await db.room_members.update_one(
            {"userId": user_id, "roomId": room_id},
            {"$set": {
                "userId": user_id,
                "roomId": room_id,
                "joinedAt": datetime.utcnow(),
                "username": current_user["username"],
                "profilePhoto": current_user.get("photoUrl"),
                "level": current_user.get("level", 0),
                "onlineStatus": True,
            }},
            upsert=True,
        )
        await db.rooms.update_one(
            {"_id": candidate["_id"]},
            {"$inc": {"currentUserCount": 1}}
        )

    # Track current + last room
    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"currentRoomId": room_id, "lastRoomId": room_id}}
    )

    return {
        "roomId": room_id,
        "roomName": candidate["roomName"],
        "wasResumed": was_resumed,
    }

@api_router.get("/rooms/{room_id}/priority-welcomes")
async def get_priority_welcomes(room_id: str, since_ms: int = 6000):
    """Return active VIP Elite priority welcome notifications for a room
    that were created within the last `since_ms` milliseconds (default 6s)."""
    cutoff = datetime.utcnow() - timedelta(milliseconds=max(1000, min(since_ms, 60000)))
    docs = await db.elite_welcomes.find({
        "roomId": room_id,
        "createdAt": {"$gte": cutoff},
    }).sort("createdAt", -1).to_list(20)
    result = []
    for d in docs:
        result.append({
            "id": str(d["_id"]),
            "tier": d.get("tier"),
            "tierLabel": d.get("tierLabel"),
            "userId": d.get("userId"),
            "username": d.get("username"),
            "displayName": d.get("displayName"),
            "photoUrl": d.get("photoUrl"),
            "vipBadgeId": d.get("vipBadgeId"),
            "auraType": d.get("auraType"),
            "auraColor": d.get("auraColor"),
            "usernameColor": d.get("usernameColor"),
            "message": d.get("message", ""),
            "durationMs": d.get("durationMs", 4000),
            "createdAt": d.get("createdAt").isoformat() if d.get("createdAt") else None,
        })
    return result

@api_router.get("/rooms/{room_id}/members")
async def get_room_members(room_id: str):
    connected = list(connected_ids(room_id))
    members = await db.room_members.find({"roomId": room_id, "userId": {"$in": connected}}).to_list(36)
    # Enrich with current vipTier from users collection
    enriched = []
    for member in members:
        user_doc = await db.users.find_one({"_id": ObjectId(member["userId"])})
        if not user_doc or str(user_doc.get("currentRoomId")) != room_id:
            continue
        enriched.append({
            "userId": member["userId"],
            "username": member["username"],
            "displayName": user_doc.get("displayName", member["username"]) if user_doc else member["username"],
            "profilePhoto": user_doc.get("photoUrl") if user_doc else member.get("profilePhoto"),
            "vipTier": effective_vip_tier(user_doc) if user_doc else None,
            "vipBadgeId": user_doc.get("vipBadgeId") if user_doc else None,
            "auraType": user_doc.get("auraType") if user_doc else None,
            "auraColor": user_doc.get("auraColor") if user_doc else None,
            "usernameColor": user_doc.get("usernameColor") if user_doc else None,
            "enlargedAvatar": bool(user_doc.get("enlargedAvatar", False)) if user_doc else False,
            "onlineStatus": member.get("onlineStatus", True)
        })
    return enriched

@api_router.get("/rooms/{room_id}/activities")
async def get_room_activities(room_id: str, limit: int = 50, skip: int = 0):
    """Get activity feed for a room"""
    activities = await db.room_activities.find(
        {"roomId": room_id}
    ).sort("createdAt", -1).skip(skip).limit(limit).to_list(limit)

    return [
        {
            "id": str(activity["_id"]),
            "roomId": activity["roomId"],
            "activityType": activity["activityType"],
            "actorId": activity["actorId"],
            "actorName": activity["actorName"],
            "actorPhoto": activity.get("actorPhoto"),
            "actorVipTier": activity.get("actorVipTier"),
            "targetId": activity.get("targetId"),
            "targetName": activity.get("targetName"),
            "targetPhoto": activity.get("targetPhoto"),
            "metadata": activity.get("metadata", {}),
            "createdAt": activity["createdAt"],
        }
        for activity in activities
    ]

# ==================== MESSAGE ROUTES ====================

@api_router.get("/messages/{room_id}")
async def get_messages(room_id: str, limit: int = 50):
    messages = await db.messages.find({"roomId": room_id}).sort("createdAt", -1).limit(limit).to_list(limit)
    messages.reverse()

    # Bulk-load sender user docs to attach VIP customizations
    sender_ids = list({msg["senderId"] for msg in messages if msg.get("senderId") and msg["senderId"] != "system"})
    senders_map: Dict[str, dict] = {}
    for sid in sender_ids:
        try:
            u = await db.users.find_one({"_id": ObjectId(sid)})
            if u:
                senders_map[sid] = u
        except Exception:
            pass

    result = []
    for msg in messages:
        sender = senders_map.get(msg.get("senderId"), {})
        result.append({
            "id": str(msg["_id"]),
            "roomId": msg["roomId"],
            "senderId": msg["senderId"],
            "senderName": msg["senderName"],
            "senderPhoto": sender.get("photoUrl") or msg.get("senderPhoto"),
            "messageText": msg["messageText"],
            "createdAt": msg["createdAt"],
            "reactions": msg.get("reactions", []),
            "senderVipTier": effective_vip_tier(sender),
            "senderVipBadgeId": sender.get("vipBadgeId"),
            "senderAuraType": sender.get("auraType"),
            "senderAuraColor": sender.get("auraColor"),
            "senderChatColor": sender.get("chatColor"),
            "senderUsernameColor": sender.get("usernameColor"),
            "senderEnlargedAvatar": bool(sender.get("enlargedAvatar", False)),
        })
    return result

@api_router.post("/messages/{room_id}")
async def send_message(room_id: str, message_data: MessageCreate, current_user: dict = Depends(get_current_user)):
    # Check if user is in the room
    if current_user.get("currentRoomId") != room_id:
        raise HTTPException(status_code=403, detail="You must be in the room to send messages")

    user_id = str(current_user["_id"])

    body = message_data.messageText.strip()
    if not body or len(body) > 1000:
        raise HTTPException(status_code=422, detail="Write a message between 1 and 1000 characters.")

    now = datetime.utcnow()
    allowed = await db.users.update_one(
        {"_id": ObjectId(user_id), "$or": [
            {"lastRoomMessageAt": {"$exists": False}},
            {"lastRoomMessageAt": {"$lte": now - timedelta(seconds=1)}},
        ]},
        {"$set": {"lastRoomMessageAt": now}},
    )
    if not allowed.modified_count:
        raise HTTPException(status_code=429, detail="Wait a second before sending another message.")

    # Create message
    message_doc = {
        "roomId": room_id,
        "senderId": user_id,
        "senderName": current_user["displayName"],
        "senderPhoto": current_user.get("photoUrl"),
        "messageText": body,
        "createdAt": datetime.utcnow(),
        "reactions": []
    }

    result = await db.messages.insert_one(message_doc)

    # Broadcast message
    message_obj = {
        "id": str(result.inserted_id),
        "roomId": room_id,
        "senderId": user_id,
        "senderName": current_user["displayName"],
        "senderPhoto": current_user.get("photoUrl"),
        "messageText": body,
        "createdAt": message_doc["createdAt"].isoformat(),
        "reactions": [],
        "senderVipTier": current_user.get("vipTier"),
        "senderVipBadgeId": current_user.get("vipBadgeId"),
        "senderAuraType": current_user.get("auraType"),
        "senderAuraColor": current_user.get("auraColor"),
        "senderChatColor": current_user.get("chatColor"),
        "senderUsernameColor": current_user.get("usernameColor"),
        "senderEnlargedAvatar": bool(current_user.get("enlargedAvatar", False)),
    }

    await manager.broadcast(room_id, {
        "type": "new_message",
        "message": message_obj
    })

    return message_obj
