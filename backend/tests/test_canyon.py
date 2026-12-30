"""Exercise the websocket race with two- and thirteen-driver grids."""
import asyncio
import os
import sys
import subprocess
from pathlib import Path


def test_canyon():
    subprocess.run([sys.executable, __file__], cwd=Path(__file__).resolve().parents[1], check=True)


async def check():
    import motor.motor_asyncio
    import mongomock_motor
    from unittest.mock import patch, AsyncMock
    from fastapi import WebSocketDisconnect
    sys.path.insert(0, os.getcwd())
    os.environ.update(MONGO_URL="mongodb://localhost", SECRET_KEY="test"*16)
    motor.motor_asyncio.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
    from routes import canyon as gp
    p = dict(lane=0, nitro=True, state=dict(d=0, speed=0, fuel=100, x=0))
    for _ in range(100):
        gp.step(p)
        assert p["state"]["boost"]
    gp.step(p)
    assert not p["state"]["boost"] and p["state"]["fuel"] == 0

    bot = dict(ws=None, lane=0, nitro=True, state=dict(d=6250,speed=0,fuel=100,x=0))
    for _ in range(500):
        gp.step(bot)
        assert not bot["state"]["boost"] and bot["state"]["speed"] <= 45
    assert bot["state"]["d"] >= gp.RACE_METRES

    a, b = dict(x=0,d=10,speed=70), dict(x=0,d=12,speed=50)
    gp.separate(a,b,-7)
    assert b["d"]-a["d"] >= 6.39 and a["speed"] < 50
    a["d"] = b["d"]
    gp.separate(a,b,0)
    assert abs(a["x"]-b["x"]) > 3.19

    drivers = [dict(lane=lane, nitro=False, state=dict(d=0, speed=0, fuel=100, x=lane*3.5))
               for lane in (-1, 1)]
    a,b = [p["state"] for p in drivers]
    for tick in range(6500):
        gap = a["d"]-b["d"]
        drivers[0]["lane"] = ((tick//37)%3)-1
        drivers[1]["lane"] = ((tick//41)%3)-1
        for driver in drivers:
            gp.step(driver)
        gp.separate(a,b,gap)
        assert abs(a["d"]-b["d"]) >= 6.399 or abs(a["x"]-b["x"]) >= 3.19
        if max(a["d"],b["d"]) >= gp.RACE_METRES:
            break
    else:
        raise AssertionError("No driver finished the 7 km course")

    assert gp.pickup_spacing(13)<gp.pickup_spacing(2)
    state=dict(x=0,d=111,fuel=100)
    gp.collect(state,109,13)
    gp.collect(state,109,13)
    assert state["fuel"]==120
    state.update(x=13,speed=65)
    gp.step(dict(lane=1.3,state=state,nitro=False))
    assert 60<state["speed"]<65
    for _ in range(80):
        gp.step(dict(lane=1.3,state=state,nitro=False))
    assert state["speed"] < 40
    test_driver=dict(lane=0,state=dict(x=0,d=0,speed=0,fuel=100),gas=True,steer=0,nitro=False)
    for _ in range(60):
        gp.step(test_driver)
    car=test_driver["state"]
    assert car["speed"]>28
    test_driver.update(steer=1,hand=True)
    for _ in range(6):
        gp.step(test_driver)
    assert car["drift"] and car["lateral"]>0
    test_driver.update(steer=-1,hand=False)
    for _ in range(8):
        gp.step(test_driver)
    assert car["lateral"]<0
    test_driver.update(steer=0,gas=False,brake=True)
    for _ in range(50):
        gp.step(test_driver)
    assert car["speed"]==0 and abs(car["steer"])<.001
    pack=[dict(ws=True,gone=False,lane=(-1)**i*.65,nitro=False,
               state=dict(x=(-1)**i*3.25,d=-8*(i//2),speed=0,fuel=100)) for i in range(13)]
    for tick in range(3500):
        for i,driver in enumerate(pack):
            if tick%61==0:
                driver["lane"]=((i+tick//61)%5-2)*.5
        gp.drive(pack)
        for i,driver in enumerate(pack):
            a=driver["state"]
            for other in pack[:i]:
                b=other["state"]
                assert abs(a["d"]-b["d"])>=6.399 or abs(a["x"]-b["x"])>=3.199

    from bson import ObjectId
    from unittest.mock import MagicMock
    store = MagicMock()
    session = AsyncMock()
    session.__aenter__.return_value = session
    store.client.start_session = AsyncMock(return_value=session)
    async def transaction(callback):
        await callback(session)
    session.with_transaction.side_effect = transaction
    store.canyon_pools.insert_one = AsyncMock()
    store.canyon_pools.find_one_and_delete = AsyncMock()
    store.users.update_one = AsyncMock()
    store.coin_transactions.insert_one = AsyncMock()
    accounts = [{"uid": str(ObjectId())} for _ in range(2)]
    with patch.object(gp, "db", store):
        await gp.debit(accounts, 0)
        store.client.start_session.assert_not_called()
        await gp.debit(accounts, 100)
        assert store.coin_transactions.insert_one.await_count == 2
        for driver, call in zip(accounts, store.users.update_one.await_args_list):
            assert call.args == ({"_id": ObjectId(driver["uid"]), "coins": {"$gte": 100}}, {"$inc": {"coins": -100}})
            assert call.kwargs["session"] is session
        pool = store.canyon_pools.insert_one.await_args.args[0]
        store.canyon_pools.find_one_and_delete.side_effect = [pool, None, pool]
        await gp.settle(pool["_id"], 0)
        assert store.coin_transactions.insert_one.await_args.args[0]["amount"] == 200
        await gp.settle(pool["_id"], 0)
        assert store.coin_transactions.insert_one.await_count == 3
        await gp.settle(pool["_id"])
        assert store.coin_transactions.insert_one.await_count == 5
        store.users.update_one.return_value.modified_count = 0
        try:
            await gp.debit(accounts, 10)
        except ValueError:
            pass
        else:
            raise AssertionError("Insufficient balance accepted")

    class Socket:
        def __init__(self, name, **kwargs):
            self.queue = asyncio.Queue()
            self.frames = asyncio.Queue()
            self.queue.put_nowait(dict(token=name, model=0, fee=0, **kwargs))
            self.task = asyncio.create_task(gp.canyon(self))

        async def accept(self):
            pass

        async def receive_json(self):
            msg = await self.queue.get()
            if msg is None:
                raise WebSocketDisconnect()
            return msg

        async def send_json(self, data):
            await self.frames.put(data)

        async def close(self):
            await self.queue.put(None)

        async def read(self):
            return await asyncio.wait_for(self.frames.get(), 2)

    async def account(credentials):
        return dict(_id=credentials.credentials, displayName=credentials.credentials, coins=100)

    with patch.object(gp, "get_current_user", account):
        a = Socket("first", mode="host")
        code = (await a.read())["waiting"]
        duplicate = Socket("first", mode="join", code=code)
        assert "error" in await duplicate.read()
        b = Socket("second", mode="join", code=code)
        assert (await b.read())["drivers"]==2
        await a.queue.put({"start":True})
        while "waiting" in (initial:=await a.read()):
            pass
        assert initial["countdown"] == 60
        assert len((await b.read())["cars"]) == 2
        await b.close()
        while (frame := await a.read())["winner"] is None:
            pass
        assert frame["winner"] == 0
        await asyncio.gather(a.task, b.task, duplicate.task)
        assert not gp.waiting and not gp.active
        grid=[Socket(str(i),mode="public") for i in range(13)]
        for driver in grid:
            while "waiting" in (frame:=await driver.read()):
                pass
            assert len(frame["cars"])==13
        for driver in grid[1:]:
            await driver.close()
        while (frame:=await grid[0].read())["winner"] is None:
            pass
        assert frame["winner"]==0
        await asyncio.gather(*(driver.task for driver in grid))
        assert not gp.active


if __name__ == "__main__":
    asyncio.run(check())
