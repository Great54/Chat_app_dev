from shared import (
    Any,
    Depends,
    Dict,
    ObjectId,
    Optional,
    api_router,
    datetime,
    db,
    effective_vip_tier,
    get_current_user,
)

# ==================== FEED ====================

@api_router.get("/feed")
async def get_feed(
    limit: int = 30,
    before: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Return feed items for the current user.
    Includes: my own activities (all audiences) + friends' activities where audience='friends'.
    Newest first. Supports cursor pagination via `before` (ISO timestamp).
    """
    me_id = str(current_user["_id"])

    # Get friend ids
    friendships = await db.friends.find({
        "status": "accepted",
        "$or": [{"senderId": me_id}, {"receiverId": me_id}],
    }).to_list(500)
    friend_ids = [
        f["receiverId"] if f["senderId"] == me_id else f["senderId"]
        for f in friendships
    ]

    query: Dict[str, Any] = {
        "$or": [
            {"userId": me_id},  # my own activities
            {"userId": {"$in": friend_ids}, "audience": "friends"},
        ],
    }
    if before:
        try:
            query["createdAt"] = {"$lt": datetime.fromisoformat(before.replace("Z", "+00:00")).replace(tzinfo=None)}
        except Exception:
            pass

    items = await db.activities.find(query).sort("createdAt", -1).limit(min(limit, 100)).to_list(limit)

    # Build subject (user) info map
    user_ids = list({i["userId"] for i in items})
    users_map: Dict[str, dict] = {}
    for uid in user_ids:
        try:
            u = await db.users.find_one({"_id": ObjectId(uid)})
            if u:
                users_map[uid] = {
                    "id": str(u["_id"]),
                    "username": u["username"],
                    "displayName": u["displayName"],
                    "photoUrl": u.get("photoUrl"),
                    "vipTier": effective_vip_tier(u),
                }
        except Exception:
            continue

    result = []
    for it in items:
        subject = users_map.get(it["userId"], {})
        result.append({
            "id": str(it["_id"]),
            "type": it["type"],
            "message": it["message"],
            "metadata": it.get("metadata", {}),
            "audience": it.get("audience", "friends"),
            "createdAt": it["createdAt"].isoformat() + "Z",
            "user": subject,
            "actor": {
                "id": it.get("actorId"),
                "displayName": it.get("actorName"),
                "photoUrl": it.get("actorPhoto"),
                "vipTier": it.get("actorVipTier"),
            } if it.get("actorId") else None,
            "isOwn": it["userId"] == me_id,
        })
    return result

@api_router.get("/feed/unread-count")
async def get_feed_unread_count(current_user: dict = Depends(get_current_user)):
    """Number of feed items newer than user's last seen timestamp."""
    me_id = str(current_user["_id"])
    last_seen = current_user.get("feedLastSeenAt") or datetime.utcfromtimestamp(0)

    friendships = await db.friends.find({
        "status": "accepted",
        "$or": [{"senderId": me_id}, {"receiverId": me_id}],
    }).to_list(500)
    friend_ids = [
        f["receiverId"] if f["senderId"] == me_id else f["senderId"]
        for f in friendships
    ]

    count = await db.activities.count_documents({
        "$or": [
            {"userId": me_id},
            {"userId": {"$in": friend_ids}, "audience": "friends"},
        ],
        "createdAt": {"$gt": last_seen},
        "actorId": {"$ne": me_id},  # don't count actions I initiated
    })
    return {"count": count}

@api_router.post("/feed/mark-seen")
async def mark_feed_seen(current_user: dict = Depends(get_current_user)):
    """Mark the current time as the feed last-seen for the user."""
    await db.users.update_one(
        {"_id": current_user["_id"]},
        {"$set": {"feedLastSeenAt": datetime.utcnow()}},
    )
    return {"message": "ok"}

@api_router.get("/avatars/predefined")
async def get_predefined_avatars():
    """Get predefined avatars - returns sample placeholder list"""
    avatars = [
        {
            "id": f"avatar_{i}",
            "category": "default",
            "avatarUrl": f"https://api.dicebear.com/7.x/avataaars/svg?seed=avatar_{i}",
        }
        for i in range(1, 9)
    ]
    return avatars
