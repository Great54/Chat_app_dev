from routes.rooms import connected_ids
from shared import db, ObjectId
from shared import (
    HTTPAuthorizationCredentials,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
    app,
    asyncio,
    get_current_user,
    manager,
)

# ==================== WEBSOCKET ====================

@app.websocket("/ws/room/{room_id}")
async def websocket_endpoint(websocket: WebSocket, room_id: str):
    await websocket.accept()
    try:
        token = await asyncio.wait_for(websocket.receive_text(), timeout=5)
        if len(token) > 4096:
            raise ValueError("Invalid token")
        user = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token))
        if user.get("currentRoomId") != room_id:
            raise ValueError("Join the room first")
    except WebSocketDisconnect:
        return
    except (HTTPException, ValueError, TimeoutError):
        await websocket.close(code=1008)
        return
    websocket.state.account_id = user["_id"]
    room = await db.rooms.find_one({"_id": ObjectId(room_id)}, {"maxCapacity": 1})
    connected = connected_ids(room_id)
    if not room or (user["_id"] not in connected and len(connected) >= room.get("maxCapacity", 36)):
        await websocket.close(code=1008, reason="Room unavailable")
        return
    await manager.connect(websocket, room_id)
    try:
        await websocket.send_json({"type": "ready"})
        await manager.broadcast(room_id, {"type": "roster_changed"})
        while True:
            await websocket.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        manager.disconnect(websocket, room_id)
        await manager.broadcast(room_id, {"type": "roster_changed"})
