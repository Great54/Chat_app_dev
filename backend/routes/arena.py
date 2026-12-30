from shared import (
    ALGORITHM,
    JWTError,
    ObjectId,
    SECRET_KEY,
    WebSocket,
    WebSocketDisconnect,
    api_router,
    asyncio,
    db,
    json,
    jwt,
)
from routes.arena_inventory import owned_companions
from routes.match_state import shelter_run

@api_router.websocket("/games/shelter-run")
async def shelter_run_socket(socket: WebSocket):
    await socket.accept()
    try:
        raw = await asyncio.wait_for(socket.receive_text(), timeout=5)
        if len(raw) > 4096:
            await socket.close(code=1008)
            return
        join = json.loads(raw)
        claims = jwt.decode(join["token"], SECRET_KEY, algorithms=[ALGORITHM])
        uid = claims["sub"]
        companion = join["companion"]
        if not isinstance(companion, str) or not companion or len(companion) > 64 or not companion.replace("-", "").isalnum():
            raise ValueError("Invalid companion")
        if not ObjectId.is_valid(uid):
            raise ValueError("Invalid player")
        account = await db.users.find_one({"_id": ObjectId(uid)}, {"displayName": 1, "arenaCompanions": 1, "username": 1, "photoUrl": 1})
        if not account:
            raise ValueError("Unknown player")
        if companion not in owned_companions(account):
            await socket.close(code=1008, reason="Select a companion owned by your account.")
            return
    except WebSocketDisconnect:
        return
    except (ValueError, TypeError, KeyError, JWTError, TimeoutError):
        await socket.close(code=1008)
        return
    await shelter_run.join(socket, uid, account.get("displayName") or "Player", companion, practice=join.get("mode") == "bots", difficulty=join.get("difficulty","normal"),
                           username=account.get("username"), photo=account.get("photoUrl"), reports=db.user_reports)
