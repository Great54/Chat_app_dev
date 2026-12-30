from shared import (
    HTTPAuthorizationCredentials,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
    api_router,
    asyncio,
    get_current_user,
    notification_connections,
)

@api_router.websocket("/notifications/live")
async def notification_socket(socket: WebSocket):
    await socket.accept()
    try:
        token = await asyncio.wait_for(socket.receive_text(), timeout=5)
        if len(token) > 4096:
            await socket.close(code=1008)
            return
        user = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token))
    except WebSocketDisconnect:
        return
    except (HTTPException, ValueError, TimeoutError):
        await socket.close(code=1008)
        return
    uid = str(user["_id"])
    peers = notification_connections.setdefault(uid, set())
    peers.add(socket)
    try:
        await socket.send_json({"type": "notifications_changed"})
        while True:
            await socket.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        peers.discard(socket)
        if not peers:
            notification_connections.pop(uid, None)
