from routes.game_records import solo_result
from shared import (
    BaseModel,
    Depends,
    HTTPException,
    ObjectId,
    Optional,
    add_coins,
    api_router,
    create_notification,
    datetime,
    db,
    get_current_user,
    random,
    timedelta,
)

# ==================== GAMES ====================

@api_router.post("/games/spin-wheel")
async def spin_wheel(current_user: dict = Depends(get_current_user)):
    """Spin the wheel game - costs 10 coins, random reward"""
    user_id = str(current_user["_id"])

    # Check if user has enough coins
    if current_user.get("coins", 0) < 10:
        raise HTTPException(status_code=400, detail="Not enough coins")


    # Random reward (0-100 coins)
    reward = random.choice([0, 5, 10, 20, 50, 100])

    await solo_result(user_id, "Spin wheel", reward)

    # Notify on big wins
    if reward >= 50:
        await create_notification({
            "userId": user_id,
            "title": "🎉 Big Win!",
            "body": f"You won {reward} coins on Spin the Wheel!",
            "type": "game",
            "createdAt": datetime.utcnow(),
            "readStatus": False
        })

    return {"reward": reward, "message": f"You won {reward} coins!"}

@api_router.post("/games/card-game/draw")
async def draw_card_game(current_user: dict = Depends(get_current_user)):
    """Draw a card (1-13), higher wins against house"""
    user_id = str(current_user["_id"])

    # Check if user has enough coins
    if current_user.get("coins", 0) < 10:
        raise HTTPException(status_code=400, detail="Not enough coins")


    # Draw cards
    player_card = random.randint(1, 13)
    house_card = random.randint(1, 13)

    result = "draw"
    reward = 0

    if player_card > house_card:
        result = "win"
        reward = 25
    elif player_card < house_card:
        result = "lose"
    else:
        result = "draw"
        reward = 10  # Get money back

    await solo_result(user_id, "House card", reward, cards=[player_card,house_card])
    return {
        "playerCard": player_card,
        "houseCard": house_card,
        "result": result,
        "reward": reward
    }

# ==================== MULTIPLAYER ROOM GAMES ====================

GAME_TIMER_SECONDS = 20
# Pretty stock images from Unsplash for game logos / banners
GAME_TYPES = {
    "card_higher": {
        "name": "Higher Card",
        "minPlayers": 2,
        "maxPlayers": 6,
        "entryFee": 10,
        "image": "https://images.unsplash.com/photo-1541278107931-e006523892df?w=800&q=70",
        "icon": "card",
        "tagline": "Draw the highest card — winner & runner-up take the pot",
    },
    "dice_roll": {
        "name": "Dice Roll",
        "minPlayers": 2,
        "maxPlayers": 6,
        "entryFee": 10,
        "image": "https://images.unsplash.com/photo-1606167668584-78701c57f13d?w=800&q=70",
        "icon": "dice",
        "tagline": "Roll two dice — highest sum wins, runner-up gets share",
    },
}

class HostGameRequest(BaseModel):
    gameType: str
    entryFee: Optional[int] = None  # Custom entry fee; min 1, defaults to game type's default
    maxPlayers: Optional[int] = None  # Custom max; min 2

def _serialize_game(game: dict) -> dict:
    """Convert game session document to API response"""
    expires_at = game.get("expiresAt")
    seconds_remaining = 0
    if expires_at and game["status"] == "waiting":
        delta = (expires_at - datetime.utcnow()).total_seconds()
        seconds_remaining = max(0, int(delta))

    gt_cfg = GAME_TYPES.get(game["gameType"], {})
    return {
        "id": str(game["_id"]),
        "roomId": game["roomId"],
        "gameType": game["gameType"],
        "gameTypeName": gt_cfg.get("name", game["gameType"]),
        "image": gt_cfg.get("image"),
        "icon": gt_cfg.get("icon", "game-controller"),
        "tagline": gt_cfg.get("tagline", ""),
        "hostId": game["hostId"],
        "hostName": game["hostName"],
        "players": game["players"],
        "status": game["status"],
        "minPlayers": game["minPlayers"],
        "maxPlayers": game["maxPlayers"],
        "entryFee": game["entryFee"],
        "pot": game["pot"],
        "winnerId": game.get("winnerId"),
        "winnerName": game.get("winnerName"),
        "runnerUpId": game.get("runnerUpId"),
        "runnerUpName": game.get("runnerUpName"),
        "winnerShare": game.get("winnerShare"),
        "runnerShare": game.get("runnerShare"),
        "secondsRemaining": seconds_remaining,
        "createdAt": game["createdAt"],
        "completedAt": game.get("completedAt"),
    }

async def _resolve_game(game: dict) -> dict:
    """Resolve a game when timer expires: pick winner or abort if not enough players"""
    game_id = game["_id"]

    if len(game["players"]) < game["minPlayers"]:
        # Abort - refund all players their entry fee.
        # IMPORTANT: also flag the original negative entry-fee transactions for
        # this game as `refunded:true` so the coins-spent leaderboard does NOT
        # treat the cancelled entry fee as spent. The refund credit itself is
        # positive and already excluded by the leaderboard's `amount<0` filter.
        await db.coin_transactions.update_many(
            {
                "gameId": str(game_id),
                "type": "game",
                "amount": {"$lt": 0},
            },
            {"$set": {"refunded": True, "refundedAt": datetime.utcnow()}},
        )
        for player in game["players"]:
            await add_coins(player["userId"], game["entryFee"], "game", "Game aborted - refund", game_id=str(game_id))

        await db.game_sessions.update_one(
            {"_id": game_id},
            {"$set": {"status": "aborted", "completedAt": datetime.utcnow()}}
        )

        # Post system message to chat
        await db.messages.insert_one({
            "roomId": game["roomId"],
            "senderId": "system",
            "senderName": "🎮 System",
            "senderPhoto": None,
            "messageText": f"{GAME_TYPES[game['gameType']]['name']} game aborted — not enough players. Entry fees refunded.",
            "createdAt": datetime.utcnow(),
            "reactions": [],
            "isSystem": True
        })

        return await db.game_sessions.find_one({"_id": game_id})

    # Play game - assign random values
    game_type = game["gameType"]
    players_with_results = []

    for player in game["players"]:
        if game_type == "card_higher":
            result_value = random.randint(1, 13)
        elif game_type == "dice_roll":
            result_value = random.randint(1, 6) + random.randint(1, 6)
        else:
            result_value = random.randint(1, 100)

        players_with_results.append({
            **player,
            "result": result_value
        })

    # Sort by result desc — tie-breaker: original join order (stable sort)
    ranked = sorted(players_with_results, key=lambda p: -p["result"])
    winner = ranked[0]
    runner_up = ranked[1] if len(ranked) > 1 else None

    # A duel pays both entries to the winner. Larger room games retain their split.
    pot = game["pot"]
    runner_share = pot // 2 if len(ranked) > 2 else 0
    winner_share = pot - runner_share

    # Mark placements on each player
    for idx, p in enumerate(ranked):
        if idx == 0:
            p["placement"] = 1
            p["coinsWon"] = winner_share
            p["pointsEarned"] = 10
        elif idx == 1:
            p["placement"] = 2
            p["coinsWon"] = runner_share
            p["pointsEarned"] = 5
        else:
            p["placement"] = idx + 1
            p["coinsWon"] = 0
            p["pointsEarned"] = 0

    # Award winner
    await add_coins(winner["userId"], winner_share, "game_win", f"Won {GAME_TYPES[game_type]['name']} game")
    await db.users.update_one(
        {"_id": ObjectId(winner["userId"])},
        {"$inc": {"pointsEarned": 10, "gameWins": 1}}
    )

    # Award runner-up
    if runner_up:
        if runner_share:
            await add_coins(runner_up["userId"], runner_share, "game_runnerup", f"Runner-up in {GAME_TYPES[game_type]['name']}")
        await db.users.update_one(
            {"_id": ObjectId(runner_up["userId"])},
            {"$inc": {"pointsEarned": 5, "gameRunnerUps": 1}}
        )

    # Notify winner
    await create_notification({
        "userId": winner["userId"],
        "title": "🏆 You Won!",
        "body": f"+{winner_share} coins · +10 points in {GAME_TYPES[game_type]['name']}",
        "type": "game",
        "createdAt": datetime.utcnow(),
        "readStatus": False
    })
    # Notify runner-up
    if runner_up:
        await create_notification({
            "userId": runner_up["userId"],
            "title": "🥈 Runner-up!",
            "body": (f"+{runner_share} coins · " if runner_share else "") + f"+5 points in {GAME_TYPES[game_type]['name']}",
            "type": "game",
            "createdAt": datetime.utcnow(),
            "readStatus": False
        })

    # Update game session
    await db.game_sessions.update_one(
        {"_id": game_id},
        {"$set": {
            "status": "completed",
            "players": ranked,
            "winnerId": winner["userId"],
            "winnerName": winner["displayName"],
            "runnerUpId": runner_up["userId"] if runner_up else None,
            "runnerUpName": runner_up["displayName"] if runner_up else None,
            "winnerShare": winner_share,
            "runnerShare": runner_share,
            "completedAt": datetime.utcnow()
        }}
    )

    # Post system message to chat
    rs_text = f" · 🥈 {runner_up['displayName']} +{runner_share}" if runner_up and runner_share else ""
    await db.messages.insert_one({
        "roomId": game["roomId"],
        "senderId": "system",
        "senderName": "🎮 System",
        "senderPhoto": None,
        "messageText": f"🏆 {winner['displayName']} won +{winner_share} coins in {GAME_TYPES[game_type]['name']}{rs_text}",
        "createdAt": datetime.utcnow(),
        "reactions": [],
        "isSystem": True
    })

    return await db.game_sessions.find_one({"_id": game_id})

async def _check_and_resolve_if_expired(game: dict) -> dict:
    """Check if game waiting timer has expired and resolve it"""
    if game["status"] == "waiting" and datetime.utcnow() >= game["expiresAt"]:
        return await _resolve_game(game)
    return game

@api_router.post("/rooms/{room_id}/games")
async def host_room_game(room_id: str, req: HostGameRequest, current_user: dict = Depends(get_current_user)):
    """Host a new multiplayer game in a room"""
    user_id = str(current_user["_id"])

    # Verify game type
    if req.gameType not in GAME_TYPES:
        raise HTTPException(status_code=400, detail="Invalid game type")

    game_config = GAME_TYPES[req.gameType]
    # Resolve custom entry fee + max players (with sane bounds)
    entry_fee = req.entryFee if req.entryFee is not None else game_config["entryFee"]
    if entry_fee < 1:
        raise HTTPException(status_code=400, detail="Entry fee must be at least 1 coin")
    if entry_fee > 100000:
        raise HTTPException(status_code=400, detail="Entry fee too high (max 100000)")
    max_players = req.maxPlayers if req.maxPlayers is not None else game_config["maxPlayers"]
    if max_players < 2:
        raise HTTPException(status_code=400, detail="Need at least 2 players")
    if max_players > 32:
        raise HTTPException(status_code=400, detail="Max players is 32")

    # Verify user is in this room
    if current_user.get("currentRoomId") != room_id:
        raise HTTPException(status_code=403, detail="You must be in the room to host a game")

    # Check user has entry fee
    if current_user.get("coins", 0) < entry_fee:
        raise HTTPException(status_code=400, detail=f"Need at least {entry_fee} coins to host")

    # Check if user already has an active game in this room
    existing = await db.game_sessions.find_one({
        "roomId": room_id,
        "hostId": user_id,
        "status": "waiting"
    })
    if existing:
        existing = await _check_and_resolve_if_expired(existing)
        if existing["status"] == "waiting":
            raise HTTPException(status_code=400, detail="You already have an active game in this room")

    # Deduct entry fee from host (tagged with gameId so the abort path can
    # mark it refunded for the coins-spent leaderboard)
    expires_at = datetime.utcnow() + timedelta(seconds=GAME_TIMER_SECONDS)
    session = {
        "roomId": room_id,
        "gameType": req.gameType,
        "hostId": user_id,
        "hostName": current_user["displayName"],
        "players": [{
            "userId": user_id,
            "username": current_user["username"],
            "displayName": current_user["displayName"],
            "photoUrl": current_user.get("photoUrl"),
        }],
        "status": "waiting",
        "minPlayers": game_config["minPlayers"],
        "maxPlayers": max_players,
        "entryFee": entry_fee,
        "pot": entry_fee,
        "expiresAt": expires_at,
        "createdAt": datetime.utcnow(),
        "gameState": {}
    }
    result = await db.game_sessions.insert_one(session)
    session["_id"] = result.inserted_id
    game_id_str = str(result.inserted_id)

    await add_coins(user_id, -entry_fee, "game", f"Hosted {game_config['name']} entry fee", game_id=game_id_str)

    # Post system message to chat announcing the game
    await db.messages.insert_one({
        "roomId": room_id,
        "senderId": "system",
        "senderName": "🎮 System",
        "senderPhoto": None,
        "messageText": f"{current_user['displayName']} hosted a {game_config['name']} game! Join within 20s · {entry_fee} coins entry",
        "createdAt": datetime.utcnow(),
        "reactions": [],
        "isSystem": True
    })

    return _serialize_game(session)

@api_router.post("/games/{game_id}/join")
async def join_room_game(game_id: str, current_user: dict = Depends(get_current_user)):
    """Join a multiplayer game"""
    user_id = str(current_user["_id"])

    game = await db.game_sessions.find_one({"_id": ObjectId(game_id)})
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    # Check timer (auto-resolve if expired)
    game = await _check_and_resolve_if_expired(game)

    if game["status"] != "waiting":
        raise HTTPException(status_code=400, detail="Game is not accepting players")

    # Verify user is in the game's room
    if current_user.get("currentRoomId") != game["roomId"]:
        raise HTTPException(status_code=403, detail="You must be in the same room to join")

    # Check not already joined
    if any(p["userId"] == user_id for p in game["players"]):
        raise HTTPException(status_code=400, detail="You already joined this game")

    # Check capacity
    if len(game["players"]) >= game["maxPlayers"]:
        raise HTTPException(status_code=400, detail="Game is full")

    # Check coins
    if current_user.get("coins", 0) < game["entryFee"]:
        raise HTTPException(status_code=400, detail=f"Need {game['entryFee']} coins to join")

    # Deduct entry fee
    await add_coins(user_id, -game["entryFee"], "game", f"Joined {game['gameType']} game", game_id=str(game["_id"]))

    # Add player to game
    player_data = {
        "userId": user_id,
        "username": current_user["username"],
        "displayName": current_user["displayName"],
        "photoUrl": current_user.get("photoUrl"),
    }

    await db.game_sessions.update_one(
        {"_id": ObjectId(game_id)},
        {"$push": {"players": player_data}, "$inc": {"pot": game["entryFee"]}}
    )

    updated_game = await db.game_sessions.find_one({"_id": ObjectId(game_id)})
    return _serialize_game(updated_game)

@api_router.get("/rooms/{room_id}/games")
async def get_room_games(room_id: str, current_user: dict = Depends(get_current_user)):
    """Get active and recently completed games in a room"""
    # Recent cutoff: include games completed within last 30 seconds (for results display)
    cutoff = datetime.utcnow() - timedelta(seconds=30)

    games = await db.game_sessions.find({
        "roomId": room_id,
        "$or": [
            {"status": "waiting"},
            {"completedAt": {"$gte": cutoff}}
        ]
    }).sort("createdAt", -1).to_list(20)

    # Auto-resolve expired waiting games
    resolved_games = []
    for game in games:
        game = await _check_and_resolve_if_expired(game)
        resolved_games.append(game)

    return [_serialize_game(g) for g in resolved_games]

@api_router.get("/games/{game_id}")
async def get_game_state(game_id: str, current_user: dict = Depends(get_current_user)):
    """Get detailed state of a specific game"""
    game = await db.game_sessions.find_one({"_id": ObjectId(game_id)})
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    # Auto-resolve if expired
    game = await _check_and_resolve_if_expired(game)

    return _serialize_game(game)

@api_router.get("/games/types/list")
async def list_game_types():
    """List available multiplayer game types"""
    return [
        {"id": key, **value}
        for key, value in GAME_TYPES.items()
    ]
