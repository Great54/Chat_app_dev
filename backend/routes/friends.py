from shared import (
    Depends,
    FriendRequest,
    HTTPException,
    ObjectId,
    _create_activity,
    api_router,
    create_notification,
    datetime,
    db,
    get_current_user,
    notification_connections,
)

# ==================== FRIENDS ====================

@api_router.post("/friends/request")
async def send_friend_request(friend_req: FriendRequest, current_user: dict = Depends(get_current_user)):
    sender_id = str(current_user["_id"])
    if not ObjectId.is_valid(friend_req.receiverId):
        raise HTTPException(status_code=400, detail="Invalid user id")
    receiver_id = str(ObjectId(friend_req.receiverId))
    if sender_id == receiver_id:
        raise HTTPException(status_code=400, detail="You cannot add yourself as a friend")

    if not await db.users.find_one({"_id": ObjectId(receiver_id)}, {"_id": 1}):
        raise HTTPException(404, "Account not found.")
    # Check if already friends or request exists
    existing = await db.friends.find_one({
        "$or": [
            {"senderId": sender_id, "receiverId": receiver_id},
            {"senderId": receiver_id, "receiverId": sender_id}
        ]
    })

    if existing:
        raise HTTPException(status_code=400, detail="Friend request already exists")

    await db.friends.insert_one({
        "senderId": sender_id,
        "receiverId": receiver_id,
        "status": "pending",
        "createdAt": datetime.utcnow()
    })

    # Create notification
    await create_notification({
        "userId": receiver_id,
        "title": "New Friend Request",
        "body": f"{current_user['displayName']} sent you a friend request",
        "type": "friend_request",
        "createdAt": datetime.utcnow(),
        "readStatus": False
    })

    # Feed activity for the receiver (self-only — they should see it in their own feed)
    await _create_activity(
        user_id=receiver_id,
        actor_id=sender_id,
        activity_type="friend_request_received",
        message=f"{current_user['displayName']} sent you a friend request",
        metadata={
            "senderId": sender_id,
            "senderName": current_user['displayName'],
            "senderPhoto": current_user.get("photoUrl"),
        },
        audience="self",
    )

    return {"message": "Friend request sent"}

@api_router.post("/friends/accept/{request_id}")
async def accept_friend_request(request_id: str, current_user: dict = Depends(get_current_user)):
    friend_req = await db.friends.find_one({"_id": ObjectId(request_id)})
    if not friend_req:
        raise HTTPException(status_code=404, detail="Friend request not found")

    if friend_req["receiverId"] != str(current_user["_id"]):
        raise HTTPException(status_code=403, detail="Not authorized")
    if friend_req["senderId"].lower() == friend_req["receiverId"].lower():
        raise HTTPException(status_code=400, detail="You cannot add yourself as a friend")

    await db.friends.update_one(
        {"_id": ObjectId(request_id)},
        {"$set": {"status": "accepted"}}
    )

    # Notify sender that request was accepted
    await create_notification({
        "userId": friend_req["senderId"],
        "title": "Friend Request Accepted",
        "body": f"{current_user['displayName']} accepted your friend request",
        "type": "friend_accepted",
        "createdAt": datetime.utcnow(),
        "readStatus": False
    })

    # Feed activity for both sides (visible to friends → social)
    sender_user = await db.users.find_one({"_id": ObjectId(friend_req["senderId"])})
    sender_name = sender_user.get("displayName", "Someone") if sender_user else "Someone"
    await _create_activity(
        user_id=friend_req["senderId"],
        actor_id=str(current_user["_id"]),
        activity_type="friend_added",
        message=f"became friends with {current_user['displayName']}",
        metadata={
            "friendId": str(current_user["_id"]),
            "friendName": current_user['displayName'],
            "friendPhoto": current_user.get("photoUrl"),
        },
        audience="friends",
    )
    await _create_activity(
        user_id=str(current_user["_id"]),
        actor_id=friend_req["senderId"],
        activity_type="friend_added",
        message=f"became friends with {sender_name}",
        metadata={
            "friendId": friend_req["senderId"],
            "friendName": sender_name,
            "friendPhoto": sender_user.get("photoUrl") if sender_user else None,
        },
        audience="friends",
    )

    return {"message": "Friend request accepted"}

@api_router.get("/friends/list")
async def get_friends(current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])

    friends = await db.friends.find({
        "$or": [{"senderId": user_id}, {"receiverId": user_id}],
        "status": "accepted"
    }).to_list(100)

    friend_ids = []
    for friend in friends:
        if friend["senderId"] == user_id:
            friend_ids.append(friend["receiverId"])
        else:
            friend_ids.append(friend["senderId"])

    # Get user details
    friend_users = []
    for friend_id in friend_ids:
        user = await db.users.find_one({"_id": ObjectId(friend_id)})
        if user:
            friend_users.append({
                "id": str(user["_id"]),
                "username": user["username"],
                "displayName": user["displayName"],
                "photoUrl": user.get("photoUrl"),
                "level": user.get("level", 0),
                "onlineStatus": bool(notification_connections.get(str(user["_id"])))
            })

    return friend_users

@api_router.get("/friends/pending")
async def get_pending_requests(current_user: dict = Depends(get_current_user)):
    """Get friend requests received by current user (pending)"""
    user_id = str(current_user["_id"])

    pending = await db.friends.find({
        "receiverId": user_id,
        "status": "pending"
    }).to_list(100)

    requests = []
    for req in pending:
        sender = await db.users.find_one({"_id": ObjectId(req["senderId"])})
        if sender:
            requests.append({
                "requestId": str(req["_id"]),
                "senderId": str(sender["_id"]),
                "username": sender["username"],
                "displayName": sender["displayName"],
                "photoUrl": sender.get("photoUrl"),
                "level": sender.get("level", 0),
                "createdAt": req["createdAt"]
            })

    return requests

@api_router.get("/friends/sent")
async def get_sent_requests(current_user: dict = Depends(get_current_user)):
    """Get friend requests sent by current user (pending)"""
    user_id = str(current_user["_id"])

    sent = await db.friends.find({
        "senderId": user_id,
        "status": "pending"
    }).to_list(100)

    requests = []
    for req in sent:
        receiver = await db.users.find_one({"_id": ObjectId(req["receiverId"])})
        if receiver:
            requests.append({
                "requestId": str(req["_id"]),
                "receiverId": str(receiver["_id"]),
                "username": receiver["username"],
                "displayName": receiver["displayName"],
                "photoUrl": receiver.get("photoUrl"),
                "level": receiver.get("level", 0),
                "createdAt": req["createdAt"]
            })

    return requests

@api_router.post("/friends/reject/{request_id}")
async def reject_friend_request(request_id: str, current_user: dict = Depends(get_current_user)):
    friend_req = await db.friends.find_one({"_id": ObjectId(request_id)})
    if not friend_req:
        raise HTTPException(status_code=404, detail="Friend request not found")

    if friend_req["receiverId"] != str(current_user["_id"]):
        raise HTTPException(status_code=403, detail="Not authorized")

    await db.friends.delete_one({"_id": ObjectId(request_id)})

    return {"message": "Friend request rejected"}

@api_router.delete("/friends/{friend_id}")
async def remove_friend(friend_id: str, current_user: dict = Depends(get_current_user)):
    """Remove a friend (delete accepted friendship)"""
    user_id = str(current_user["_id"])

    result = await db.friends.delete_one({
        "$or": [
            {"senderId": user_id, "receiverId": friend_id, "status": "accepted"},
            {"senderId": friend_id, "receiverId": user_id, "status": "accepted"}
        ]
    })

    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Friendship not found")

    return {"message": "Friend removed"}

@api_router.get("/search/users")
async def search_users(q: str, current_user: dict = Depends(get_current_user)):
    """Search users by username or display name"""
    user_id = str(current_user["_id"])

    if len(q) < 2:
        return []

    # Case-insensitive search on username and displayName
    users = await db.users.find({
        "_id": {"$ne": current_user["_id"]},
        "$or": [
            {"username": {"$regex": q, "$options": "i"}},
            {"displayName": {"$regex": q, "$options": "i"}}
        ]
    }).limit(20).to_list(20)

    # Get friend status for each
    results = []
    for user in users:
        target_id = str(user["_id"])

        # Check friendship status
        friendship = await db.friends.find_one({
            "$or": [
                {"senderId": user_id, "receiverId": target_id},
                {"senderId": target_id, "receiverId": user_id}
            ]
        })

        if friendship:
            if friendship["status"] == "accepted":
                friend_status = "friends"
            elif friendship["senderId"] == user_id:
                friend_status = "sent"
            else:
                friend_status = "received"
        else:
            friend_status = "none"

        results.append({
            "id": target_id,
            "username": user["username"],
            "displayName": user["displayName"],
            "photoUrl": user.get("photoUrl"),
            "level": user.get("level", 0),
            "onlineStatus": bool(notification_connections.get(str(user["_id"]))),
            "friendStatus": friend_status
        })

    return results


@api_router.get("/friends/by-username/{username}")
async def by_username(username: str, current_user: dict = Depends(get_current_user)):
    account = await db.users.find_one({"username": username.strip().lower()}, {"_id": 1})
    if not account:
        raise HTTPException(404, "No account with this username.")
    return {"id": str(account["_id"])}
