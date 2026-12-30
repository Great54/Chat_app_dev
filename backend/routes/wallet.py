from shared import (
    Depends,
    HTTPException,
    _create_activity,
    add_coins,
    api_router,
    datetime,
    db,
    get_current_user,
)

# ==================== COINS & XP ====================

@api_router.get("/coins/transactions")
async def get_coin_transactions(current_user: dict = Depends(get_current_user), limit: int = 50):
    transactions = await db.coin_transactions.find(
        {"userId": str(current_user["_id"])}
    ).sort("createdAt", -1).limit(limit).to_list(limit)

    return [
        {
            "id": str(tx["_id"]),
            "amount": tx["amount"],
            "type": tx["type"],
            "description": tx["description"],
            "createdAt": tx["createdAt"]
        } for tx in transactions
    ]

@api_router.post("/coins/daily-reward")
async def claim_daily_reward(current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["_id"])
    last_seen = current_user.get("lastSeen", datetime.utcnow())

    # Check if already claimed today
    if (datetime.utcnow() - last_seen).total_seconds() < 86400:  # 24 hours
        raise HTTPException(status_code=400, detail="Daily reward already claimed")

    await add_coins(user_id, 50, "daily_login", "Daily login bonus")
    await _create_activity(
        user_id=user_id,
        actor_id=None,
        activity_type="coins_received",
        message="claimed 50 daily login coins",
        metadata={"amount": 50, "source": "daily_login"},
        audience="self",
    )
    return {"message": "Daily reward claimed", "coins": 50}
