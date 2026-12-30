from shared import (
    Depends,
    HTTPException,
    ObjectId,
    Optional,
    ReportPayload,
    UpdateProfile,
    UserProfile,
    _build_user_profile,
    api_router,
    datetime,
    db,
    effective_vip_tier,
    get_current_user,
    notification_connections,
)

# ==================== USER ROUTES ====================

@api_router.put("/users/profile", response_model=UserProfile)
async def update_profile(update_data: UpdateProfile, current_user: dict = Depends(get_current_user)):
    fields = update_data.model_dump(exclude_unset=True)
    if any(value is not None and len(value) > 3_000_000 for value in fields.values()):
        raise HTTPException(status_code=422, detail="Profile image is too large.")
    if len(fields.get("displayName") or "") > 80 or len(fields.get("bio") or "") > 2000:
        raise HTTPException(status_code=422, detail="Profile text is too long.")
    if "displayName" in fields and not (fields["displayName"] or "").strip():
        raise HTTPException(status_code=422, detail="Display name is required.")
    user_id = ObjectId(current_user["_id"])
    if fields:
        await db.users.update_one({"_id": user_id}, {"$set": fields})
    updated_user = await db.users.find_one({"_id": user_id})
    return _build_user_profile(updated_user)

@api_router.get("/users/{user_id}")
async def get_user(user_id: str, current_user: dict = Depends(get_current_user)):
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=404, detail="User not found")
    public_fields = ("username", "displayName", "photoUrl", "bannerUrl", "bio", "onlineStatus")
    user = await db.users.find_one({"_id": ObjectId(user_id)}, {key: 1 for key in public_fields})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"id": str(user["_id"]), **{key: user.get(key) for key in public_fields},
            "onlineStatus": bool(notification_connections.get(user_id))}

@api_router.get("/users/{user_id}/profile-card")
async def get_profile_card(user_id: str, current_user: dict = Depends(get_current_user)):
    """Rich profile data for the profile popup / profile page.
    Returns user info + friend status + friend count + isBlocked + isSelf."""
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=400, detail="Invalid user id")
    user = await db.users.find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    me_id = str(current_user["_id"])
    target_id = str(user["_id"])
    is_self = me_id == target_id

    # Friend count for target
    friend_count = await db.friends.count_documents({
        "status": "accepted",
        "$or": [{"senderId": target_id}, {"receiverId": target_id}],
    })

    # Friendship status with current user
    friend_status = "none"
    friend_request_id: Optional[str] = None
    if not is_self:
        friendship = await db.friends.find_one({
            "$or": [
                {"senderId": me_id, "receiverId": target_id},
                {"senderId": target_id, "receiverId": me_id},
            ]
        })
        if friendship:
            friend_request_id = str(friendship["_id"])
            if friendship["status"] == "accepted":
                friend_status = "friends"
            elif friendship["senderId"] == me_id:
                friend_status = "sent"
            else:
                friend_status = "received"

    # Block status — is the current user blocking target?
    is_blocked = await db.user_blocks.find_one({
        "blockerId": me_id,
        "blockedId": target_id,
    }) is not None

    # Badges (computed from vipTier + future achievements)
    badges = []
    vip = effective_vip_tier(user)
    if vip == "elite":
        badges.append({"id": "elite", "label": "ELITE", "color": "#FF6B9D", "icon": "diamond"})
    elif vip == "pro":
        badges.append({"id": "pro", "label": "PRO", "color": "#FFD700", "icon": "star"})

    # Posts count (across all rooms)
    posts_count = await db.board_posts.count_documents({"authorId": target_id})

    # Profile likes (NEW): "like this user" feature — 1 like per (liker, target).
    # Likes received on the user's POSTS are still kept as `postLikesCount` for legacy.
    likes_count = await db.profile_likes.count_documents({"targetUserId": target_id})
    me_id = str(current_user["_id"])
    has_liked = False
    if me_id != target_id:
        has_liked = bool(await db.profile_likes.find_one({"targetUserId": target_id, "likerId": me_id}))

    # Legacy post-likes aggregate (kept for backwards-compat consumers)
    post_likes_pipeline = [
        {"$match": {"authorId": target_id}},
        {"$project": {"likes_n": {"$size": {"$ifNull": ["$likes", []]}}}},
        {"$group": {"_id": None, "total": {"$sum": "$likes_n"}}},
    ]
    post_likes_doc = await db.board_posts.aggregate(post_likes_pipeline).to_list(1)
    post_likes_count = post_likes_doc[0]["total"] if post_likes_doc else 0

    return {
        "id": target_id,
        "username": user["username"],
        "displayName": user["displayName"],
        "photoUrl": user.get("photoUrl"),
        "bannerUrl": user.get("bannerUrl"),
        "bio": user.get("bio", ""),
        "vipTier": vip,
        "onlineStatus": bool(notification_connections.get(target_id)),
        "lastSeen": user.get("lastSeen"),
        "createdAt": user.get("createdAt"),
        **({"coins": user.get("coins", 0)} if is_self else {}),
        "level": user.get("level", 0),
        "badges": badges,
        "friendCount": friend_count,
        "postsCount": posts_count,
        "likesCount": likes_count,
        "postLikesCount": post_likes_count,
        "hasLiked": has_liked,
        "friendStatus": friend_status,
        "friendRequestId": friend_request_id,
        "isBlocked": is_blocked,
        "isSelf": is_self,
        # VIP Pro customization
        "vipBadgeId": user.get("vipBadgeId"),
        "auraType": user.get("auraType"),
        "auraColor": user.get("auraColor"),
        "chatColor": user.get("chatColor"),
        "usernameColor": user.get("usernameColor"),
        "pmBoxColor": user.get("pmBoxColor"),
        "enlargedAvatar": bool(user.get("enlargedAvatar", False)),
    }

@api_router.post("/users/{user_id}/like")
async def like_user_profile(user_id: str, current_user: dict = Depends(get_current_user)):
    """Toggle a "profile like" from the current user toward target user.
    Uses an upsert/delete on `profile_likes`; 1 like per (liker, target) pair.
    Idempotent: calling twice in a row just toggles."""
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=400, detail="Invalid user id")
    user_id = str(ObjectId(user_id))
    me_id = str(current_user["_id"])
    if me_id == user_id:
        raise HTTPException(status_code=400, detail="You can't like your own profile")
    target = await db.users.find_one({"_id": ObjectId(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    existing = await db.profile_likes.find_one({"targetUserId": user_id, "likerId": me_id})
    if existing:
        await db.profile_likes.delete_one({"_id": existing["_id"]})
        liked = False
    else:
        await db.profile_likes.insert_one({
            "targetUserId": user_id,
            "likerId": me_id,
            "likerName": current_user["displayName"],
            "createdAt": datetime.utcnow(),
        })
        liked = True

    new_count = await db.profile_likes.count_documents({"targetUserId": user_id})
    return {"hasLiked": liked, "likesCount": new_count, "userId": user_id}

@api_router.get("/users/{user_id}/friends")
async def get_user_friends(user_id: str, current_user: dict = Depends(get_current_user), limit: int = 30):
    """List of accepted friends of a given user. Only the user themselves can see this list."""
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=400, detail="Invalid user id")

    # Privacy: only the user can view their own friends list
    if str(current_user["_id"]) != user_id:
        raise HTTPException(status_code=403, detail="Friends list is private")

    friendships = await db.friends.find({
        "status": "accepted",
        "$or": [{"senderId": user_id}, {"receiverId": user_id}],
    }).to_list(limit)

    friend_ids = []
    for f in friendships:
        friend_ids.append(f["receiverId"] if f["senderId"] == user_id else f["senderId"])

    result = []
    for fid in friend_ids:
        try:
            u = await db.users.find_one({"_id": ObjectId(fid)})
        except Exception:
            continue
        if not u:
            continue
        result.append({
            "id": str(u["_id"]),
            "username": u["username"],
            "displayName": u["displayName"],
            "photoUrl": u.get("photoUrl"),
            "vipTier": effective_vip_tier(u),
            "onlineStatus": bool(notification_connections.get(str(u["_id"]))),
        })
    return result

# ==================== BLOCK / REPORT ====================

@api_router.post("/users/{user_id}/block")
async def block_user(user_id: str, current_user: dict = Depends(get_current_user)):
    me_id = str(current_user["_id"])
    if me_id == user_id:
        raise HTTPException(status_code=400, detail="You cannot block yourself")
    target = await db.users.find_one({"_id": ObjectId(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    await db.user_blocks.update_one(
        {"blockerId": me_id, "blockedId": user_id},
        {"$set": {
            "blockerId": me_id,
            "blockedId": user_id,
            "createdAt": datetime.utcnow(),
        }},
        upsert=True,
    )
    # Also remove any existing friendship
    await db.friends.delete_many({
        "$or": [
            {"senderId": me_id, "receiverId": user_id},
            {"senderId": user_id, "receiverId": me_id},
        ]
    })
    return {"message": "User blocked", "isBlocked": True}

@api_router.delete("/users/{user_id}/block")
async def unblock_user(user_id: str, current_user: dict = Depends(get_current_user)):
    me_id = str(current_user["_id"])
    result = await db.user_blocks.delete_one({"blockerId": me_id, "blockedId": user_id})
    return {"message": "User unblocked", "isBlocked": False, "removed": result.deleted_count}

@api_router.post("/users/{user_id}/report")
async def report_user(user_id: str, payload: ReportPayload, current_user: dict = Depends(get_current_user)):
    me_id = str(current_user["_id"])
    if me_id == user_id:
        raise HTTPException(status_code=400, detail="You cannot report yourself")
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=404, detail="User not found")
    target = await db.users.find_one({"_id": ObjectId(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    await db.user_reports.insert_one({
        "reporterId": me_id,
        "reportedId": user_id,
        "reason": payload.reason,
        "details": payload.details or "",
        "createdAt": datetime.utcnow(),
        "status": "open",
    })
    return {"message": "Report submitted. Our team will review it shortly."}
