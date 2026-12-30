from shared import (
    Depends,
    GIFTS_CATALOG,
    GiftSendPayload,
    HTTPException,
    ObjectId,
    _create_activity,
    add_coins,
    api_router,
    create_notification,
    create_room_activity,
    datetime,
    db,
    get_current_user,
)

# ==================== GIFTS ====================

@api_router.get("/gifts/catalog")
async def get_gift_catalog():
    return GIFTS_CATALOG

@api_router.post("/gifts/send")
async def send_gift(payload: GiftSendPayload, current_user: dict = Depends(get_current_user)):
    me_id = str(current_user["_id"])
    if me_id == payload.receiverId:
        raise HTTPException(status_code=400, detail="You cannot send a gift to yourself")

    gift = next((g for g in GIFTS_CATALOG if g["id"] == payload.giftId), None)
    if not gift:
        raise HTTPException(status_code=400, detail="Invalid gift")

    receiver = await db.users.find_one({"_id": ObjectId(payload.receiverId)})
    if not receiver:
        raise HTTPException(status_code=404, detail="Recipient not found")

    if current_user.get("coins", 0) < gift["price"]:
        raise HTTPException(
            status_code=400,
            detail=f"Need {gift['price']} coins (you have {current_user.get('coins', 0)})",
        )

    # Deduct coins from sender
    await add_coins(me_id, -gift["price"], "gift_sent", f"Sent {gift['name']} to {receiver['displayName']}")

    # Log gift
    await db.gifts.insert_one({
        "senderId": me_id,
        "senderName": current_user["displayName"],
        "senderPhoto": current_user.get("photoUrl"),
        "receiverId": payload.receiverId,
        "giftId": gift["id"],
        "giftName": gift["name"],
        "giftIcon": gift["icon"],
        "giftColor": gift.get("color"),
        "price": gift["price"],
        "message": payload.message or "",
        "createdAt": datetime.utcnow(),
    })

    # Notify receiver
    await create_notification({
        "userId": payload.receiverId,
        "title": f"🎁 You received a {gift['name']}!",
        "body": f"{current_user['displayName']} sent you a {gift['name']}",
        "type": "gift",
        "relatedUserId": me_id,
        "createdAt": datetime.utcnow(),
        "readStatus": False,
    })

    # Feed activities
    await _create_activity(
        user_id=payload.receiverId,
        actor_id=me_id,
        activity_type="gift_received",
        message=f"received a {gift['name']} from {current_user['displayName']}",
        metadata={
            "giftId": gift["id"],
            "giftName": gift["name"],
            "giftIcon": gift["icon"],
            "giftColor": gift.get("color"),
            "price": gift["price"],
        },
        audience="friends",
    )
    await _create_activity(
        user_id=me_id,
        actor_id=payload.receiverId,
        activity_type="gift_sent",
        message=f"sent a {gift['name']} to {receiver['displayName']}",
        metadata={
            "giftId": gift["id"],
            "giftName": gift["name"],
            "giftIcon": gift["icon"],
            "giftColor": gift.get("color"),
            "price": gift["price"],
            "receiverName": receiver['displayName'],
            "receiverPhoto": receiver.get("photoUrl"),
        },
        audience="self",
    )

    # Also log to room feed if sender is in a room
    current_room_id = current_user.get("currentRoomId")
    if current_room_id:
        await create_room_activity(
            room_id=current_room_id,
            activity_type="vip_gifted",
            actor_id=me_id,
            target_id=payload.receiverId,
            target_name=receiver.get("displayName"),
            target_photo=receiver.get("photoUrl"),
            metadata={
                "giftId": gift["id"],
                "giftName": gift["name"],
                "giftIcon": gift["icon"]
            }
        )

    return {
        "message": f"Sent {gift['name']} to {receiver['displayName']}",
        "gift": gift,
        "remainingCoins": current_user.get("coins", 0) - gift["price"],
    }
