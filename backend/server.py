from worker_limit import check_workers

check_workers()

from shared import (
    CORSMiddleware,
    DEFAULT_AVATAR_FILES,
    NOTIFICATION_LIMIT,
    NOTIFICATION_MAX_AGE,
    NOTIFICATION_ORDER,
    ROOM_JOIN_NOTIFICATION,
    ROOT_DIR,
    USERNAME_COLLATION,
    api_router,
    app,
    asyncio,
    client,
    datetime,
    db,
    logger,
    pick_random_default_avatar,
    time,
    timedelta,
    trim_notifications,
)
from routes import live  # noqa: F401
from routes import accounts  # noqa: F401
from routes import profile  # noqa: F401
from routes import shop  # noqa: F401
from routes import feed  # noqa: F401
from routes import rooms  # noqa: F401
from routes import inbox  # noqa: F401
from routes import room_socket  # noqa: F401
from routes import wallet  # noqa: F401
from routes import friends  # noqa: F401
from routes import notifications  # noqa: F401
from routes import games, game_records, odd_signal  # noqa: F401
from routes import coins  # noqa: F401
from routes import boards  # noqa: F401
from routes import initial_rooms  # noqa: F401
from routes.initial_rooms import initialize_rooms
from routes import tournaments as _tournaments_router  # noqa: E402, F401
from routes import leaderboard as _leaderboard_router  # noqa: E402, F401
from routes import vip as _vip_router  # noqa: E402, F401

# Include router
from routes.match_state import shelter_run


@app.on_event("startup")
async def recover_nightfall_matches():
    try:
        await asyncio.wait_for(shelter_run.restore(), timeout=4)
    except Exception:
        logger.exception("Could not restore Nightfall matches")
    app.state.nightfall_checkpointer = asyncio.create_task(shelter_run.save_periodically())


@app.on_event("shutdown")
async def save_nightfall_matches():
    task = getattr(app.state, "nightfall_checkpointer", None)
    if task:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    try:
        await asyncio.wait_for(shelter_run.checkpoint(time.monotonic()), timeout=2)
    except Exception:
        logger.exception("Could not save Nightfall matches on shutdown")


from routes import arena  # noqa: F401
from routes import health  # noqa: F401
from routes import collection, social, device_import, tables, canyon  # noqa: F401

app.include_router(api_router)

# Static files (room thumbnails, etc.). Mounted under /api/static so the
# Kubernetes ingress (which only routes /api/* to the backend) forwards
# requests correctly.
from fastapi.staticfiles import StaticFiles  # noqa: E402
app.mount("/api/static", StaticFiles(directory=str(ROOT_DIR / "static")), name="static")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
async def _ensure_initial_rooms():
    try:
        if not await db.rooms.find_one({}, {"_id": 1}):
            await initialize_rooms()
        else:
            await initial_rooms.ensure_country_rooms()
    except Exception:
        logger.exception("Could not initialize default rooms")


@app.on_event("startup")
async def _ensure_indexes():
    """Create necessary unique indexes (idempotent)."""
    await db.duel_queue.create_index("expires", expireAfterSeconds=0)
    await db.duel_queue.create_index([("game",1),("entry",1),("code",1),("expires",1)])
    await db.game_results.create_index("tickets", unique=True, sparse=True)
    await db.game_results.create_index([("players.uid",1),("completedAt",-1)])
    for collection in (db.game_sessions, db.tournaments):
        await collection.create_index([("players.userId",1),("status",1),("completedAt",-1)])
    await db.friendly_tables.create_index("expires", expireAfterSeconds=0)
    await db.friendly_tables.create_index("code", unique=True)
    await db.local_boards.create_index([("owner", 1), ("post.id", 1)], unique=True)
    await db.private_messages.create_index([("participants", 1), ("sentAt", 1)])
    for field in ("senderId", "recipientId"):
        await db.companion_gifts.create_index(field)
    await db.users.create_index(
        "username", unique=True, name="unique_username", collation=USERNAME_COLLATION
    )
    try:
        await db.profile_likes.create_index(
            [("targetUserId", 1), ("likerId", 1)], unique=True, name="uniq_target_liker"
        )
    except Exception as e:
        print(f"[startup] profile_likes index warn: {e}")

@app.on_event("startup")
async def _initialize_notification_retention():
    try:
        await db.notifications.create_index(
            [("userId", 1), *NOTIFICATION_ORDER], name="notifications_by_user_newest"
        )
        await db.notifications.create_index(
            "createdAt", expireAfterSeconds=int(NOTIFICATION_MAX_AGE.total_seconds())
        )
        await db.notifications.delete_many({
            "$or": [
                {"createdAt": {"$lte": datetime.utcnow() - NOTIFICATION_MAX_AGE}},
                *ROOM_JOIN_NOTIFICATION["$or"],
            ],
        })
        async for recipient in db.notifications.aggregate([
            {"$group": {"_id": "$userId", "count": {"$sum": 1}}},
            {"$match": {"count": {"$gt": NOTIFICATION_LIMIT}}},
        ]):
            await trim_notifications(recipient["_id"])
    except Exception:
        logger.exception("Could not initialize notification retention")


@app.on_event("startup")
async def _backfill_default_avatars():
    """Give every existing user with no (or stale-default) photoUrl a random default avatar."""
    try:
        valid_urls = {f"/api/static/avatars/{f}" for f in DEFAULT_AVATAR_FILES}
        # Stale defaults from a previous run (older filenames) start with this prefix
        # but are not in the current valid set.
        cursor = db.users.find(
            {
                "$or": [
                    {"photoUrl": None},
                    {"photoUrl": ""},
                    {"photoUrl": {"$exists": False}},
                    # stale autogenerated defaults: prefix matches but URL is no longer
                    # in the current file set
                    {"photoUrl": {"$regex": r"^/api/static/avatars/default-"}},
                ]
            },
            {"_id": 1, "photoUrl": 1},
        )
        users = await cursor.to_list(length=None)
        rewritten = 0
        for u in users:
            current = u.get("photoUrl")
            if current and current in valid_urls:
                continue  # already valid, skip
            await db.users.update_one(
                {"_id": u["_id"]},
                {"$set": {"photoUrl": pick_random_default_avatar()}},
            )
            rewritten += 1
        if rewritten:
            print(f"[startup] assigned default avatars to {rewritten} users")
    except Exception as e:
        print(f"[startup] default-avatar backfill warn: {e}")

@app.on_event("startup")
async def _backfill_refunded_aborts():
    """Retroactively mark spend rows for already-aborted games / cancelled
    tournaments as `refunded:true` so the coins-spent leaderboard stops
    counting cancelled entry fees. Idempotent.

    For games created BEFORE the gameId-tagging fix, transactions don't have
    a gameId field; we then fall back to matching by (userId, type, amount,
    timestamp window around the game's createdAt) which is good enough for
    historical healing.
    """
    try:
        n_games = 0
        async for g in db.game_sessions.find({"status": "aborted"}):
            gid = str(g["_id"])
            # Newer rows (tagged with gameId)
            res = await db.coin_transactions.update_many(
                {
                    "gameId": gid,
                    "type": "game",
                    "amount": {"$lt": 0},
                    "refunded": {"$ne": True},
                },
                {"$set": {"refunded": True, "refundedAt": datetime.utcnow()}},
            )
            n_games += res.modified_count
            # Legacy fallback for rows without gameId
            entry_fee = g.get("entryFee", 0)
            created = g.get("createdAt")
            if not entry_fee or not created:
                continue
            player_ids = [p.get("userId") for p in g.get("players", []) if p.get("userId")]
            for pid in player_ids:
                fb = await db.coin_transactions.update_many(
                    {
                        "userId": pid,
                        "type": "game",
                        "amount": -entry_fee,
                        "gameId": {"$exists": False},
                        "refunded": {"$ne": True},
                        "createdAt": {
                            "$gte": created - timedelta(seconds=5),
                            "$lte": created + timedelta(seconds=60),
                        },
                    },
                    {"$set": {"refunded": True, "refundedAt": datetime.utcnow(), "gameId": gid}},
                )
                n_games += fb.modified_count

        n_t = 0
        async for t in db.tournaments.find({"status": "completed", "winners": []}):
            tid = str(t["_id"])
            res = await db.coin_transactions.update_many(
                {
                    "gameId": tid,
                    "type": "tournament",
                    "amount": {"$lt": 0},
                    "refunded": {"$ne": True},
                },
                {"$set": {"refunded": True, "refundedAt": datetime.utcnow()}},
            )
            n_t += res.modified_count
            entry_fee = t.get("entryFee", 0)
            created = t.get("createdAt")
            if not entry_fee or not created:
                continue
            player_ids = [p.get("userId") for p in t.get("players", []) if p.get("userId")]
            for pid in player_ids:
                fb = await db.coin_transactions.update_many(
                    {
                        "userId": pid,
                        "type": "tournament",
                        "amount": -entry_fee,
                        "gameId": {"$exists": False},
                        "refunded": {"$ne": True},
                        "createdAt": {
                            "$gte": created - timedelta(seconds=5),
                            "$lte": created + timedelta(seconds=60),
                        },
                    },
                    {"$set": {"refunded": True, "refundedAt": datetime.utcnow(), "gameId": tid}},
                )
                n_t += fb.modified_count

        if n_games or n_t:
            print(f"[startup] flagged refunded entry-fees — games:{n_games} tournaments:{n_t}")
    except Exception as e:
        print(f"[startup] refunded-aborts backfill warn: {e}")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
