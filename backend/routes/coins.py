from shared import (
    BaseModel,
    Depends,
    HTTPException,
    ObjectId,
    Optional,
    _create_activity,
    add_coins,
    api_router,
    create_notification,
    datetime,
    db,
    get_current_user,
    timedelta,
)

# ==================== COIN GIFTING (USER → USER) ====================

DAILY_COIN_GIFT_LIMIT = 1000
MIN_COIN_GIFT = 10

class SendCoinsPayload(BaseModel):
    receiverId: str
    amount: int
    message: Optional[str] = ""

@api_router.get("/coins/send-status")
async def coin_send_status(current_user: dict = Depends(get_current_user)):
    """How many coins the current user has already gifted today (rolling 24h)."""
    me_id = str(current_user["_id"])
    since = datetime.utcnow() - timedelta(hours=24)
    pipeline = [
        {"$match": {"senderId": me_id, "createdAt": {"$gte": since}}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]
    agg = await db.coin_gifts.aggregate(pipeline).to_list(1)
    sent_today = agg[0]["total"] if agg else 0
    return {
        "sentToday": sent_today,
        "dailyLimit": DAILY_COIN_GIFT_LIMIT,
        "remainingToday": max(0, DAILY_COIN_GIFT_LIMIT - sent_today),
        "minPerSend": MIN_COIN_GIFT,
    }

@api_router.post("/coins/send")
async def send_coins(payload: SendCoinsPayload, current_user: dict = Depends(get_current_user)):
    """Send coins to another user. Min 10, daily cap 1000 outgoing per sender."""
    me_id = str(current_user["_id"])
    if me_id == payload.receiverId:
        raise HTTPException(status_code=400, detail="You can't send coins to yourself")
    if payload.amount < MIN_COIN_GIFT:
        raise HTTPException(status_code=400, detail=f"Minimum send is {MIN_COIN_GIFT} coins")
    if current_user.get("coins", 0) < payload.amount:
        raise HTTPException(status_code=400, detail="Not enough coins in your wallet")

    if not ObjectId.is_valid(payload.receiverId):
        raise HTTPException(status_code=400, detail="Invalid recipient")
    receiver = await db.users.find_one({"_id": ObjectId(payload.receiverId)})
    if not receiver:
        raise HTTPException(status_code=404, detail="Recipient not found")

    # Rolling 24h gift cap
    since = datetime.utcnow() - timedelta(hours=24)
    pipeline = [
        {"$match": {"senderId": me_id, "createdAt": {"$gte": since}}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]
    agg = await db.coin_gifts.aggregate(pipeline).to_list(1)
    sent_today = agg[0]["total"] if agg else 0
    if sent_today + payload.amount > DAILY_COIN_GIFT_LIMIT:
        remaining = max(0, DAILY_COIN_GIFT_LIMIT - sent_today)
        raise HTTPException(
            status_code=400,
            detail=f"Daily gift limit reached. You can send {remaining} more coins today.",
        )

    # Transfer
    await add_coins(me_id, -payload.amount, "coins_sent", f"Sent {payload.amount} coins to {receiver['displayName']}")
    await add_coins(payload.receiverId, payload.amount, "coins_received", f"Received {payload.amount} coins from {current_user['displayName']}")

    # Log the gift
    await db.coin_gifts.insert_one({
        "senderId": me_id,
        "receiverId": payload.receiverId,
        "amount": payload.amount,
        "message": (payload.message or "")[:200],
        "createdAt": datetime.utcnow(),
    })

    # Notify recipient
    await create_notification({
        "userId": payload.receiverId,
        "title": f"🪙 +{payload.amount} coins",
        "body": f"{current_user['displayName']} sent you {payload.amount} coins" + (f": {payload.message}" if payload.message else ""),
        "type": "coins_received",
        "relatedUserId": me_id,
        "createdAt": datetime.utcnow(),
        "readStatus": False,
    })

    # Feed activities
    await _create_activity(
        user_id=payload.receiverId,
        actor_id=me_id,
        activity_type="coins_received",
        message=f"received {payload.amount} coins from {current_user['displayName']}",
        metadata={"amount": payload.amount, "senderName": current_user["displayName"]},
        audience="friends",
    )

    return {
        "message": f"Sent {payload.amount} coins to {receiver['displayName']}",
        "amount": payload.amount,
        "sentToday": sent_today + payload.amount,
        "remainingToday": max(0, DAILY_COIN_GIFT_LIMIT - sent_today - payload.amount),
    }
