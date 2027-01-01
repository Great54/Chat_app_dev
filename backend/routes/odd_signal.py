"""Odd Signal — private roles, timed discussion and transactional coin settlement."""
import asyncio
import secrets
import time
from collections import Counter
from contextlib import suppress
from datetime import datetime, timedelta
from typing import Literal

from bson import ObjectId
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field, StrictInt
from pymongo.errors import DuplicateKeyError

from shared import app, api_router, db, get_current_user, logger

WORDS = ("Hospital", "Airport", "Bakery", "Train station", "Cinema", "Library",
         "Aquarium", "Museum", "School", "Beach", "Zoo", "Hotel", "Supermarket",
         "Fire station", "Submarine", "Farm", "Space station", "Stadium", "Circus",
         "Castle", "Mountain lodge", "Theatre", "Wedding", "Gym", "Garden",
         "Restaurant", "Amusement park", "Science lab", "Recording studio", "Spa")
FEES = range(0, 101, 10)
CAP = 8
rooms = db.odd_signal
# The app runs a single worker. Serialize public seat allocation per fee,
# and retry competing writes to the same round using its database revision.
public_queues = {fee: asyncio.Lock() for fee in FEES}


# Wake connected players after a committed change. Keep no roles in the signal.
watchers = {}


def notify(code):
    for event in watchers.get(code, ()):
        event.set()


class RoundChanged(HTTPException):
    def __init__(self):
        super().__init__(409, "Round changed. Please try again.")


async def remove(room):
    deleted = await rooms.delete_one({"_id": room["_id"], "rev": room["rev"]})
    if not deleted.deleted_count:
        raise RoundChanged()
    notify(room["code"])



class Action(BaseModel):
    action: Literal["find", "host", "join", "start", "leave", "say", "vote", "flip", "chat"]
    fee: StrictInt = 0
    code: str = Field(default="", max_length=12)
    text: str = Field(default="", max_length=180)
    target: str = Field(default="", max_length=24)
    turn: int = -1


def view(room, uid):
    if not room:
        return None
    phase = room["phase"]
    data = {k: room[k] for k in ("code", "rev", "fee", "phase", "players", "private", "turn", "messages")}
    data["remaining"] = max(0, (room["until"] - datetime.utcnow()).total_seconds())
    data["me"] = uid
    data["voted"] = uid in room["votes"]
    data["votesCast"] = len(room["votes"])
    data["flipped"] = room.get("flipped", [])
    if uid in data["flipped"] and phase != "lobby":
        data["role"] = "Spy" if uid == room["spy"] else room["word"]
    if phase == "result":
        data.update(word=room["word"], spy=room["spy"], payouts=room["payouts"],
                    verdict=room["verdict"], counts=dict(Counter(room["votes"].values())))
    return data


def outcome(room):
    ids = [p["id"] for p in room["players"]]
    votes = Counter(room["votes"].values()).most_common()
    if len(room["votes"]) <= len(ids) // 2 or (len(votes) > 1 and votes[0][1] == votes[1][1]):
        return "Draw", {uid: room["fee"] for uid in ids}
    caught = votes[0][0] == room["spy"]
    winners = [uid for uid in ids if (uid != room["spy"]) == caught]
    # Randomize who receives indivisible leftover coins, independently of join order.
    secrets.SystemRandom().shuffle(winners)
    share, extra = divmod(room["fee"] * len(ids), len(winners))
    return ("Spy caught" if caught else "Spy escaped"), {
        uid: share + int(i < extra) for i, uid in enumerate(winners)
    }


async def persist(room, transition=None):
    """Claim this revision before writing any wallet, score or history changes."""
    revision = room["rev"]
    room["rev"] += 1

    async def commit(session):
        claimed = await rooms.replace_one({"_id": room["_id"], "rev": revision}, room, session=session)
        if not claimed.matched_count:
            raise RoundChanged()
        if not transition:
            return
        fee, gid = room["fee"], str(room["_id"])
        start = transition == "start"
        draw = not start and room["verdict"] == "Draw"
        rows = []
        if draw and fee:
            await db.coin_transactions.update_many(
                {"gameId": gid, "type": "odd_entry"}, {"$set": {"refunded": True}}, session=session)
        for player in room["players"]:
            uid = player["id"]
            query = {"_id": ObjectId(uid)}
            if start:
                query["coins"] = {"$gte": fee}
            won = not start and not draw and uid in room["payouts"]
            amount = -fee if start else room["payouts"].get(uid, 0)
            inc = {"coins": amount}
            if won:
                inc.update(pointsEarned=10, gameWins=1)
            if amount or won:
                result = await db.users.update_one(query, {"$inc": inc}, session=session)
                if not result.matched_count:
                    raise HTTPException(409, "A player has insufficient coins or is unavailable.")
            if amount:
                await db.coin_transactions.insert_one(dict(
                    userId=uid, gameId=gid, amount=amount, createdAt=datetime.utcnow(),
                    type="odd_entry" if start else "game_refund" if draw else "game_win",
                    description="Odd Signal"), session=session)
            if not start:
                rows.append(dict(uid=uid, delta=amount-fee, pointsEarned=10 if won else 0,
                                 outcome="Draw" if draw else "Won" if won else "Lost"))
        if not start:
            await db.game_results.insert_one(dict(_id=room["_id"], game="Odd Signal",
                entry=fee, completedAt=datetime.utcnow(), players=rows), session=session)

    if transition:
        async with await db.client.start_session() as session:
            await session.with_transaction(commit)
    else:
        await commit(None)
    notify(room["code"])


def next_turn(room, now):
    room["turn"] += 1
    if room["turn"] >= len(room["players"]) * 2:
        room.update(phase="chat", until=now+timedelta(seconds=45))
    else:
        room.update(phase="turn", until=now+timedelta(seconds=20))


async def advance(room):
    now = datetime.utcnow()
    phase = room["phase"]
    if phase == "result" or room["until"] > now:
        return room
    if phase == "lobby":
        await remove(room)
        return None
    if phase == "vote":
        room["verdict"], room["payouts"] = outcome(room)
        room.update(phase="result", expireAt=now+timedelta(hours=1))
        await persist(room, "finish")
    else:
        if phase == "chat":
            room.update(phase="vote", until=now+timedelta(seconds=30))
        else:
            next_turn(room, now)
        await persist(room)
    return room


async def timer():
    while True:
        try:
            async for room in rooms.find({"phase": {"$ne": "result"}, "until": {"$lte": datetime.utcnow()}}):
                try:
                    await advance(room)
                except HTTPException as exc:
                    if exc.status_code != 409:
                        raise
                except Exception:
                    logger.exception("Odd Signal round transition failed")
        except Exception:
            logger.exception("Odd Signal timer unavailable")
        await asyncio.sleep(1)


@app.on_event("startup")
async def start_timer():
    await rooms.create_index("members", unique=True)
    await rooms.create_index("code", unique=True)
    await rooms.create_index("until")
    await rooms.create_index("expireAt", expireAfterSeconds=0)
    app.state.odd_timer = asyncio.create_task(timer())


@app.on_event("shutdown")
async def stop_timer():
    app.state.odd_timer.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.odd_timer


@api_router.get("/odd-signal")
async def status(user=Depends(get_current_user), code: str = "", after: int = -1):
    if not code or after < 0:
        return await snapshot(user)
    event = asyncio.Event()
    group = watchers.setdefault(code, set())
    group.add(event)
    try:
        current = await snapshot(user)
        if not current or current["code"] != code or current["rev"] != after or current["phase"] == "result":
            return current
        try:
            await asyncio.wait_for(event.wait(), timeout=min(8, current["remaining"]))
        except asyncio.TimeoutError:
            pass
        return await snapshot(user)
    finally:
        group.discard(event)
        if not group:
            watchers.pop(code, None)


async def snapshot(user):
    uid = str(user["_id"])
    room = await rooms.find_one({"members": uid})
    if not room:
        return None
    try:
        room = await advance(room)
    except RoundChanged:
        room = await rooms.find_one({"members": uid})
    return view(room, uid)


@api_router.post("/odd-signal")
async def play(body: Action, user=Depends(get_current_user)):
    if body.action == "find" and body.fee in FEES:
        async with public_queues[body.fee]:
            return await submit(body, user)
    return await submit(body, user)


async def submit(body, user):
    for attempt in range(CAP):
        try:
            return await apply_action(body, user)
        except RoundChanged:
            if attempt == CAP - 1 or body.action == "start":
                raise


async def apply_action(body, user):
    uid = str(user["_id"])
    now = datetime.utcnow()
    action = body.action
    room = await rooms.find_one({"members": uid})
    if room:
        room = await advance(room)
    if action in ("find", "host", "join"):
        if room:
            return view(room, uid)
        if body.fee not in FEES or body.fee > user.get("coins", 0):
            raise HTTPException(400, "Invalid entry or insufficient coins.")
        if action == "find":
            room = await rooms.find_one({"private": False, "phase": "lobby", "fee": body.fee,
                                         "until": {"$gt": now}, "members.7": {"$exists": False}})
        elif action == "join":
            room = await rooms.find_one({"code": body.code.strip().upper(), "phase": "lobby", "until": {"$gt": now}})
            if not room or len(room["members"]) >= CAP:
                raise HTTPException(404, "No open seats for this code.")
            if room["fee"] != body.fee:
                raise HTTPException(400, f"Select the matching entry of {room['fee']} coins first.")
        player = dict(id=uid, name=user["displayName"], photo=user.get("photoUrl"))
        try:
            if room:
                room["members"].append(uid)
                room["players"].append(player)
                await persist(room)
            else:
                room = dict(_id=ObjectId(), rev=0, members=[uid], players=[player], phase="lobby",
                            fee=body.fee, private=action=="host", code=secrets.token_hex(4).upper(),
                            until=now+timedelta(minutes=5), turn=-1, votes={}, messages=[])
                await rooms.insert_one(room)
        except DuplicateKeyError:
            raise HTTPException(409, "Seat changed. Please reconnect.")
        return view(room, uid)
    if not room or body.code != room["code"]:
        raise HTTPException(409, "This room is no longer active.")
    phase = room["phase"]
    if action == "leave" and phase in ("lobby", "result"):
        room["members"].remove(uid)
        if phase == "lobby":
            room["players"] = [p for p in room["players"] if p["id"] != uid]
        if room["members"]:
            await persist(room)
        else:
            await remove(room)
        return None
    if action == "start" and phase == "lobby" and uid == room["members"][0] and len(room["members"]) >= 3:
        room.update(spy=secrets.choice(room["members"]), word=secrets.choice(WORDS),
                    phase="reveal", flipped=[], until=now+timedelta(seconds=25))
        await persist(room, "start")
    elif action == "flip" and phase in ("reveal", "turn", "chat", "vote"):
        flipped = room.setdefault("flipped", [])
        if uid not in flipped:
            flipped.append(uid)
            if phase == "reveal" and len(flipped) == len(room["players"]):
                room["until"] = min(room["until"], now + timedelta(seconds=3))
            await persist(room)
    elif action == "chat" and phase in ("lobby", "reveal", "turn", "chat") and body.text.strip():
        if sum(m["uid"] == uid and m["kind"] == "chat" for m in room["messages"]) >= 24:
            raise HTTPException(429, "You have used your 24 chat messages for this table.")
        room["messages"].append(dict(uid=uid, at=int(time.time()*1000), text=body.text.strip(), kind="chat"))
        await persist(room)
    elif action == "say" and phase == "turn" and body.text.strip():
        turn = room["turn"]
        if phase == "turn" and (body.turn != turn or room["members"][((turn+1)//2) % len(room["members"])] != uid):
            raise HTTPException(409, "Wait for your turn.")
        room["messages"].append(dict(uid=uid, at=int(time.time()*1000), text=body.text.strip(),
                                     kind="answer" if turn%2 else "question"))
        next_turn(room, now)
        await persist(room)
    elif action == "vote" and phase == "vote" and body.target in room["members"] and body.target != uid and uid not in room["votes"]:
        room["votes"][uid] = body.target
        if len(room["votes"]) == len(room["members"]):
            room["until"] = now
            await advance(room)
        else:
            await persist(room)
    else:
        raise HTTPException(409, "That action is unavailable now.")
    return view(room, uid)
