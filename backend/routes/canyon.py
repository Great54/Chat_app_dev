"""Single-worker, authoritative 2–13 driver sprint."""
import asyncio
import secrets
import math
from datetime import datetime
from bson import ObjectId
from fastapi import WebSocket, WebSocketDisconnect, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pymongo.errors import PyMongoError
from shared import app, db, get_current_user

waiting = {}
RACE_METRES = 7000
active = set()
tasks = set()
MAX_GRID = 13
GRID_DELAY = 15


async def debit(players, fee):
    if not fee:
        return

    race_id = ObjectId()

    async def charge(session):
        await db.canyon_pools.insert_one(dict(
            _id=race_id, entrants=[p["uid"] for p in players], fee=fee
        ), session=session)
        for p in players:
            uid = p["uid"]
            result = await db.users.update_one(
                {"_id": ObjectId(uid), "coins": {"$gte": fee}},
                {"$inc": {"coins": -fee}}, session=session)
            if not result.modified_count:
                raise ValueError("A driver has insufficient coins.")
            await db.coin_transactions.insert_one(dict(
                userId=uid, amount=-fee, type="race_entry",
                description="Canyon GP entry", createdAt=datetime.utcnow()), session=session)

    async with await db.client.start_session() as session:
        await session.with_transaction(charge)
    return race_id


async def settle(race_id, winner=None, record=None):
    """Claim a pool and credit its winner (or refund all) atomically."""
    if race_id is None:
        return

    async def credit(session):
        pool = await db.canyon_pools.find_one_and_delete({"_id": race_id}, session=session)
        if not pool:
            return
        if record is not None:
            await db.game_results.insert_one(record, session=session)
        entrants = pool["entrants"]
        amount = pool["fee"] * (len(entrants) if winner is not None else 1)
        for uid in entrants if winner is None else [entrants[winner]]:
            result = await db.users.update_one({"_id": ObjectId(uid)}, {"$inc": {"coins": amount}}, session=session)
            if not result.matched_count:
                raise ValueError("Prize account unavailable.")
            await db.coin_transactions.insert_one(dict(
                userId=uid, amount=amount, type="game_refund" if winner is None else "game_win",
                description="Canyon GP refund" if winner is None else "Canyon GP prize",
                raceId=str(race_id), createdAt=datetime.utcnow()), session=session)

    async with await db.client.start_session() as session:
        await session.with_transaction(credit)


@app.on_event("startup")
async def recover_interrupted_races():
    # Match state lives in this single worker. No old race survives restart.
    async for pool in db.canyon_pools.find({}, {"_id": 1}):
        await settle(pool["_id"])


def width(d):
    return 6.6 + 1.75 * math.sin(d/94) + .6 * math.sin(d/37)


def slope(d):
    return .14 * math.cos(d/76) + .065 * math.cos(d/33)


def separate(a, b, old_gap):
    if abs(a["d"]-b["d"]) >= 6.4 or abs(a["x"]-b["x"]) >= 3.2:
        return
    if abs(old_gap) >= 6.399:
        lead, tail = (a,b) if old_gap > 0 else (b,a)
        tail["d"] = lead["d"] - 6.4
        tail["speed"] = min(tail["speed"], lead["speed"]*.96)
    else:
        left, right = sorted([a,b], key=lambda car: car["x"])
        center = (left["x"]+right["x"])/2
        left["x"], right["x"] = center-1.61, center+1.61


def pickup_spacing(count):
    return 420 - 18*(count-2)


def step(p, count=2):
    s = p["state"]
    w = width(s["d"])
    old = s["d"]
    outside = max(0, abs(s["x"])-w)
    rough = 380 < old % 730 < 480
    # Older clients and pace cars send a lane target rather than a steering axis.
    lane = p["lane"]
    target = lane*(w-1.6) if abs(lane)<=1 else math.copysign(w+6,lane)
    axis = p.get("steer", max(-1,min(1,(target-s["x"])*.48)))
    pace_bot = p.get("ws", False) is None
    throttle = p.get("gas",True)
    braking = p.get("brake",False)
    drift = p.get("hand",False) and s["speed"]>12
    s["drift"] = drift
    s["boost"] = not pace_bot and p["nitro"] and s["fuel"]>0 and not braking
    if s["boost"]:
        s["fuel"] -= 1
    s["steer"] = s.get("steer",0)+(axis-s.get("steer",0))*.44
    s["brake"] = max(0,min(1,s.get("brake",0)+(.19 if braking else -.32)))
    s["gas"] = throttle
    s["thrust"] = s.get("thrust",0)+(int(s["boost"])-s.get("thrust",0))*.26
    grip = .43 if outside>3 else .58 if outside else .77 if rough else 1
    steer = s["steer"]
    for _ in range(2):
        v = s["speed"]
        side = steer*(.6+.4*abs(steer))*min(1,v/9)*(14-v*.053)
        vy = s.get("lateral",0)
        rate = .085 if drift else .32 if vy*side<0 else .235
        vy += (side*(1.32 if drift else 1)-vy)*rate*grip
        s["lateral"] = vy
        s["x"] = max(-w-6,min(w+6,s["x"]+vy*.025))
        drive = (9 if pace_bot else 15) if throttle else 5.8 if abs(axis)>.05 else 2.4
        drag = .003*v*v+1+(1-grip)*((.78 if outside>3 else .59)*v if outside else .22*v)
        acceleration = drive+16*s["thrust"]-drag-slope(old)*9.81-30*s["brake"]-8*int(drift)
        s["speed"] = max(0,min(45 if pace_bot else 99,v+acceleration*.025))
        s["d"] += (s["speed"]+v)*.0125
    n = int(s["d"] // 183)
    if n and old < n*183 and abs(s["x"] - ((n*7+n//3)%3-1)*2.6) < 1.85:
        s["speed"] *= .81
        s["impact"] = n


def collect(state, old, count):
    spacing = pickup_spacing(count)
    n = math.floor((state["d"]-110)/spacing)
    if n < 0 or n <= state.get("pickup", -1) or old >= 110+n*spacing:
        return
    if abs(state["x"]-((n*5+1)%3-1)*2.65)<1.65:
        state["fuel"] += 20
        state["pickup"] = n


def drive(players):
    running = [p for p in players if not p["gone"] and not p["state"].get("place")]
    old = [p["state"]["d"] for p in running]
    for p in running:
        if p["ws"] is None:
            b = p["state"]
            n = int(b["d"] // 183)+1
            hole = ((n*7+n//3)%3-1)*2.6
            if n*183-b["d"] < 62 and n%5 and abs(b["x"]-hole)<2:
                p["lane"] = -.72 if hole>0 else .72
            p["nitro"] = False
        step(p, len(players))
    states = [p["state"] for p in running]
    # Resolve lateral contacts before following cars brake in each queue.
    for i,a in enumerate(states):
        for j in range(i):
            separate(a,states[j],old[i]-old[j])
    ordered = sorted(states,key=lambda s:-s["d"])
    for i,car in enumerate(ordered):
        for ahead in ordered[:i]:
            if abs(car["x"]-ahead["x"])<3.2 and car["d"]>ahead["d"]-6.4:
                car["d"]=ahead["d"]-6.4
                car["speed"]=min(car["speed"],ahead["speed"])
    for car,prev in zip(states,old):
        collect(car,prev,len(players))


async def send(p, data):
    if p["ws"] is not None and not p["gone"]:
        try:
            if "cars" in data:
                data = dict(data,seat=p["state"].get("seat",0))
            await asyncio.wait_for(p["ws"].send_json(data), .8)
        except (RuntimeError, OSError, WebSocketDisconnect, asyncio.TimeoutError):
            p["gone"] = True


async def race(players, fee):
    async def broadcast(data):
        await asyncio.gather(*(send(p, data) for p in players))

    race_id = None
    try:
        if not 2 <= len(players) <= MAX_GRID or any(p["gone"] for p in players):
            return
        race_id = await debit(players, fee)
        states = [p["state"] for p in players]
        finishers = []
        draw = False
        cutoff = 11999
        next_tick = asyncio.get_running_loop().time()
        for ticks in range(-60, 12000):
            start = asyncio.get_running_loop().time()
            if ticks >= 0:
                if players[1]["ws"] is None and players[0].get("pause") and not players[0]["gone"]:
                    while players[0].get("pause") and not players[0]["gone"]:
                        await asyncio.sleep(.05)
                drive(players)
            live = []
            for i,p in enumerate(players):
                if i in finishers:
                    continue
                if p["gone"]:
                    states[i]["retired"] = True
                else:
                    live.append(i)
            live.sort(key=lambda i:-states[i]["d"])
            crossed = [i for i in live if states[i]["d"]>=RACE_METRES]
            if crossed and not finishers:
                cutoff = min(cutoff, ticks+600)
                draw = len(crossed)>1 and states[crossed[0]]["d"]==states[crossed[1]]["d"]
            for i in crossed:
                finishers.append(i)
                states[i].update(place=len(finishers),boost=False,speed=0)
            # The final active driver's place is settled even short of the line.
            done = len(live) - len(crossed) <= 1 or ticks >= cutoff
            result = None
            if done:
                ranked = finishers+[i for i in live if i not in finishers]
                for place,i in enumerate(ranked,1):
                    states[i].update(place=place,boost=False,speed=0)
                result = -1 if draw or not ranked else ranked[0]
                record = dict(_id=race_id or ObjectId(), game="Canyon GP" if players[1]["ws"] else "Canyon GP practice",
                              completedAt=datetime.utcnow(), entry=fee, players=[
                                  dict(uid=p["uid"], distance=round(states[i]["d"]), model=states[i]["model"],
                                       place=states[i].get("place"), outcome="Draw" if result<0 else "Won" if result==i else
                                       ("Place "+str(states[i]["place"]) if "place" in states[i] else "Forfeit"),
                                       delta=0 if result<0 else fee*(len(players)-1) if result==i else -fee)
                                  for i,p in enumerate(players)])
                if race_id:
                    await settle(race_id, result if result>=0 else None, record)
                else:
                    await db.game_results.insert_one(record)
                race_id = None
            await broadcast(dict(tick=ticks,pool=fee*len(players), cars=states, countdown=max(0,-ticks), winner=result))
            if done:
                return
            next_tick = max(next_tick+.05,asyncio.get_running_loop().time()-.1)
            await asyncio.sleep(max(0,next_tick-asyncio.get_running_loop().time()))
    except ValueError as exc:
        await broadcast({"error": str(exc)})
    except (PyMongoError, NotImplementedError):
        await broadcast({"error": "Coin entries require a transactional database. Try free play."})
    finally:
        if race_id is not None:
            try:
                await settle(race_id)
            except (PyMongoError, ValueError):
                # The pending pool is retried on startup.
                pass
        for p in players:
            if p["ws"] is None:
                continue
            active.discard(p["uid"])
            try:
                await p["ws"].close()
            except (RuntimeError, OSError, WebSocketDisconnect):
                pass


def schedule(coro):
    task = asyncio.create_task(coro)
    tasks.add(task)
    task.add_done_callback(tasks.discard)


def launch(key, group):
    if waiting.get(key) is not group or not 2 <= len(group) <= MAX_GRID:
        return
    waiting.pop(key)
    for i,p in enumerate(group):
        side = 1 if i%2 else -1
        p["lane"]=side*.65
        p["state"].update(x=side*3.25,d=-8*(i//2),seat=i)
    schedule(race(group,pool_fee(group)))


def pool_fee(group):
    return group[0]["fee"]


async def lobby(key, group):
    deadline = None
    while waiting.get(key) is group:
        if len(group)<2:
            deadline = None
        elif key[0]=="public" and deadline is None:
            deadline = asyncio.get_running_loop().time()+GRID_DELAY
        seconds = math.ceil(deadline-asyncio.get_running_loop().time()) if deadline else None
        if len(group)==MAX_GRID or (seconds is not None and seconds<=0):
            launch(key,group)
            return
        await asyncio.gather(*(send(p,dict(waiting=key[1] if key[0]=="private" else "Public grid",
            seat=i, drivers=len(group), host=key[0]=="private" and i==0, seconds=seconds))
            for i,p in enumerate(group)))
        await asyncio.sleep(1)


@app.websocket("/ws/canyon")
async def canyon(ws: WebSocket):
    await ws.accept()
    player = None
    key = None
    try:
        data = await asyncio.wait_for(ws.receive_json(), 10)
        user = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=data["token"]))
        uid = str(user["_id"])
        fee, model, mode = data["fee"], data["model"], data["mode"]
        if type(fee) is not int or fee not in (0, *range(10, 101, 10)) or type(model) is not int or model not in range(4):
            raise ValueError("Invalid car or fee.")
        if fee and fee > user.get("coins", 0):
            raise ValueError("Insufficient coins.")
        if uid in active:
            raise ValueError("Already racing.")
        if mode == "bot" and fee == 0:
            key = ("bot", uid)
        elif mode == "public":
            key = ("public", fee)
        elif mode == "host":
            key = ("private", secrets.token_hex(4).upper())
        elif mode == "join" and isinstance(data.get("code"), str):
            key = ("private", data["code"])
            if key not in waiting or pool_fee(waiting[key]) != fee:
                raise ValueError("Check the invite code and entry fee.")
        else:
            raise ValueError("Invalid mode.")
        group = waiting.setdefault(key,[])
        if len(group)>=MAX_GRID:
            raise ValueError("Grid full.")
        player = dict(ws=ws, uid=uid, gone=False, lane=0, nitro=False, fee=fee,
                      state=dict(name=user["displayName"], model=model, x=0,
                                 d=0, speed=0, fuel=100, boost=False))
        active.add(uid)
        group.append(player)
        if mode=="bot":
            group.append(dict(ws=None, uid=None, gone=False, lane=1, nitro=False, fee=0,
                         state=dict(name="Pace bot", model=(model+1)%4,
                                    x=3.5, d=0, speed=0, fuel=100, boost=False)))
            launch(key,group)
        elif len(group)==MAX_GRID:
            launch(key,group)
        elif len(group)==1:
            schedule(lobby(key,group))
        while True:
            control = await asyncio.wait_for(ws.receive_json(), 720)
            if control.get("start") and key[0]=="private" and group and group[0] is player:
                launch(key,group)
            if type(control.get("lane")) in (float,int) and -1.3<=control["lane"]<=1.3:
                player["lane"]=control["lane"]
                player["nitro"]=control.get("nitro") is True
                steer=control.get("steer")
                if type(steer) in (float,int) and -1<=steer<=1:
                    player["steer"]=steer
                    for key_name in ("gas","hand","brake","pause"):
                        player[key_name]=control.get(key_name) is True
    except (ValueError, HTTPException, KeyError, TypeError, AttributeError, asyncio.TimeoutError) as exc:
        await send(dict(ws=ws, gone=False), {"error": str(exc) if isinstance(exc, ValueError) else "Reconnect to race."})
        await ws.close()
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        if player:
            player["gone"] = True
            if waiting.get(key) is group:
                group.remove(player)
                if not group:
                    waiting.pop(key)
                active.discard(uid)
