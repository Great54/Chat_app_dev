"""Account-scoped results and two-seat card/dice matchmaking."""
import secrets
from datetime import datetime, timedelta
from typing import Literal

from bson import ObjectId
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import PyMongoError

from shared import api_router, db, get_current_user


async def solo_result(uid, game, reward, entry=10, day=None, **details):
    """Keep the wallet, ledger and result in a single transaction."""
    from pymongo import ReturnDocument

    now = datetime.utcnow()
    gid = ObjectId()
    net = reward-entry
    query = {"_id":ObjectId(uid), "coins":{"$gte":entry}}
    change = {"$inc":{"coins":net}}
    if day:
        query["arenaSpinDay"] = {"$ne":day}
        change["$set"] = {"arenaSpinDay":day}

    async def save(session):
        account = await db.users.find_one_and_update(query, change, session=session,
                    return_document=ReturnDocument.AFTER, projection={"coins":1})
        if not account:
            if day:
                raise HTTPException(409, "Come back tomorrow for more spins.")
            raise HTTPException(400, "Not enough coins")
        for amount, kind in [(-entry, "game"),(reward,"daily_spin" if day else "game_win")]:
            if amount:
                await db.coin_transactions.insert_one(dict(userId=uid, gameId=str(gid),
                    type=kind, amount=amount, description=game, createdAt=now), session=session)
        outcome = "Won" if net>0 else "Lost" if net<0 else "Draw"
        await db.game_results.insert_one(dict(_id=gid, game=game, entry=entry, completedAt=now,
                players=[dict(uid=uid, outcome=outcome, delta=net)], **details), session=session)
        return account["coins"]

    async with await db.client.start_session() as session:
        return await session.with_transaction(save)


class Round(BaseModel):
    requestId: str = Field(min_length=16, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    game: Literal["higher_card", "dice_roll"]
    entry: Literal[0, 10, 20, 50]
    code: str = Field(default="", max_length=32)
    choice: int = Field(ge=0, lt=13)
    guestChoice: int | None = Field(default=None, ge=0, lt=13)


def roll(game, choices):
    if game == "higher_card":
        deck = secrets.SystemRandom().sample(range(52), 26)
        hands = [[deck[i*13 + choice]] for i, choice in enumerate(choices)]
        scores = [hand[0] % 13 + 2 for hand in hands]
    else:
        hands = [[secrets.randbelow(6)+1 for _ in range(2)] for _ in choices]
        scores = list(map(sum, hands))
    return hands, scores


def answer(record, uid):
    seats = record["players"]
    i = next(i for i, seat in enumerate(seats) if seat["uid"] == uid)
    return dict(first=seats[i]["hand"], second=seats[1-i]["hand"],
                opponent=seats[1-i]["name"], delta=seats[i]["delta"])


@api_router.post("/duels")
async def duel(body: Round, user=Depends(get_current_user)):
    uid = str(user["_id"])
    ticket = uid + "-" + body.requestId
    now = datetime.utcnow()
    saved = await db.game_results.find_one({"tickets": ticket})
    if saved:
        return answer(saved, uid)
    if user.get("coins", 0) < body.entry:
        raise HTTPException(409, "Insufficient coins.")
    me = dict(uid=uid, name=user["displayName"], choice=body.choice, ticket=ticket)
    if body.guestChoice is not None:
        if body.entry or body.code:
            raise HTTPException(400, "Shared-device play is free only.")
        other = dict(uid=None, name="Guest", choice=body.guestChoice)
    else:
        query = dict(game=body.game, entry=body.entry, code=body.code)
        host = None
        if body.code:
            table = await db.friendly_tables.find_one(dict(
                code=body.code, gameType=body.game, entryCoins=body.entry, expires={"$gt": now}))
            if not table:
                raise HTTPException(409, "This invitation has expired.")
            host = str(table["_id"])
        # One live seat per account. Polling renews it without creating another wager.
        await db.duel_queue.replace_one({"_id": uid}, dict(
            _id=uid, **query, **me, expires=now+timedelta(seconds=6)), upsert=True)
        other = await db.duel_queue.find_one({
            **query, "_id": host if host and host != uid else {"$ne": uid},
            "expires": {"$gt": now}}, sort=[("expires", 1)])
        if not other:
            return {"waiting": True}
        # A concurrent poll may have reinserted a seat just after settlement.
        if await db.game_results.find_one({"tickets":other["ticket"]},{"_id":1}):
            await db.duel_queue.delete_one({"_id":other["_id"],"ticket":other["ticket"]})
            return {"waiting": True}

    seats = [me, other]
    hands, scores = roll(body.game, [s["choice"] for s in seats])
    record = dict(_id=ObjectId(), game=body.game, completedAt=now, entry=body.entry,
                  tickets=[s["ticket"] for s in seats if s["uid"]], players=[])
    for i, seat in enumerate(seats):
        outcome = "Draw" if scores[0] == scores[1] else "Won" if scores[i] > scores[1-i] else "Lost"
        record["players"].append(dict(uid=seat["uid"], name=seat["name"], hand=hands[i],
                                      outcome=outcome, delta={"Draw":0,"Won":body.entry,"Lost":-body.entry}[outcome]))

    async def commit(session):
        previous = await db.game_results.find_one({"tickets": ticket}, session=session)
        if previous:
            return answer(previous, uid)
        for seat in seats:
            if not seat["uid"] or body.guestChoice is not None:
                continue
            claimed = await db.duel_queue.delete_one({
                "_id": seat["uid"], "ticket": seat["ticket"], "expires": {"$gt": datetime.utcnow()}
            }, session=session)
            if not claimed.deleted_count:
                raise HTTPException(409, "Seat expired. Start another round.")
        for player in record["players"]:
            if not body.entry:
                break
            result = await db.users.update_one(
                {"_id": ObjectId(player["uid"]), "coins": {"$gte": body.entry}},
                {"$inc": {"coins": player["delta"]}}, session=session)
            if not result.matched_count:
                raise HTTPException(409, "A player has insufficient coins.")
            for value, kind in [(-body.entry,"game_bet"), (body.entry+player["delta"],
                                    "game_refund" if player["delta"] == 0 else "game_win")]:
                if value:
                    await db.coin_transactions.insert_one(dict(
                        userId=player["uid"], gameId=str(record["_id"]), amount=value,
                        type=kind, description=body.game, createdAt=now), session=session)
        await db.game_results.insert_one(record, session=session)
        return answer(record, uid)

    try:
        if body.guestChoice is not None:
            return await commit(None)
        async with await db.client.start_session() as session:
            return await session.with_transaction(commit)
    except PyMongoError as exc:
        saved = await db.game_results.find_one({"tickets": ticket})
        if saved:
            return answer(saved, uid)
        raise HTTPException(503, "Could not settle the round. Check game history.") from exc


@api_router.delete("/duels/{ticket}")
async def leave_duel(ticket: str, user=Depends(get_current_user)):
    uid = str(user["_id"])
    await db.duel_queue.delete_one({"_id": uid, "ticket": uid+"-"+ticket})
    return {"ok": True}


@api_router.get("/game-history")
async def history(user=Depends(get_current_user)):
    uid = str(user["_id"])
    rows = []
    async for row in db.game_results.find({"players.uid": uid}).sort("completedAt",-1).limit(30):
        seat = next(p for p in row["players"] if p["uid"] == uid)
        rows.append(dict(id=str(row["_id"]), game=row["game"], outcome=seat["outcome"],
                         delta=seat["delta"], date=row["completedAt"]))
    for collection, tournament in [(db.game_sessions,False),(db.tournaments,True)]:
        async for row in collection.find({"players.userId": uid, "status":"completed",
                                          "completedAt":{"$type":"date"}}).sort("completedAt",-1).limit(30):
            if tournament and not row.get("pot") and not row.get("winners"):
                rows.append(dict(id=str(row["_id"]),game=row["gameType"]+" tournament",
                                 outcome="Refunded",delta=0,date=row["completedAt"]))
                continue
            if tournament:
                prize = next((w["coinsWon"] for w in row["winners"] if w["userId"]==uid),0)
            else:
                prize = (row.get("winnerShare",0) if row.get("winnerId")==uid else
                         row.get("runnerShare",0) if row.get("runnerUpId")==uid else 0)
            rows.append(dict(id=str(row["_id"]), game=row["gameType"]+(" tournament" if tournament else ""),
                             outcome="Placed" if prize else "Finished", delta=prize-row["entryFee"], date=row["completedAt"]))
    rows.sort(key=lambda r:r["date"], reverse=True)
    for row in rows:
        row["date"] = row["date"].isoformat()+"Z"
    return rows[:30]
