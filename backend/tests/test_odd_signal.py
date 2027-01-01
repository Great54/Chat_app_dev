"""Run an isolated API simulation with a transaction adapter for mongomock."""
import asyncio
import os
from pathlib import Path
import subprocess
import sys


def test_odd_signal():
    subprocess.run([sys.executable, __file__], check=True, cwd=Path(__file__).resolve().parents[1])


async def scenario():
    from datetime import datetime, timedelta
    from unittest.mock import AsyncMock, patch
    import httpx
    import motor.motor_asyncio
    import mongomock_motor
    from bson import ObjectId
    sys.path.insert(0, os.getcwd())
    os.environ.update(MONGO_URL="mongodb://localhost", SECRET_KEY="test"*16)
    motor.motor_asyncio.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
    import server
    from shared import db
    from routes import odd_signal as game

    class Session:
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def with_transaction(self, callback): return await callback(None)

    for n in range(3,9):
        for fee in range(0,101,10):
            ids = list(map(str,range(n)))
            room = dict(players=[dict(id=i) for i in ids], fee=fee, spy="0")
            for target in ("0","1"):
                verdict,payouts = game.outcome(dict(room,votes={i:target for i in ids if i!=target}))
                assert sum(payouts.values()) == n*fee
                assert max(payouts.values()) - min(payouts.values()) <= 1
                assert set(payouts) == (set(ids[1:]) if target=="0" else {"0"})
            assert game.outcome(dict(room,votes={}))[0]=="Draw"
            assert game.outcome(dict(room,votes={i:i for i in ids}))[0]=="Draw"

    await server.app.router.startup()
    with patch.object(db.client, "start_session", AsyncMock(return_value=Session())):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url="http://test/api/") as client:
            tokens,ids=[],[]
            for i in range(4):
                name="tester"+str(i)
                account=(await client.post("auth/register",json=dict(username=name,displayName=name,
                    email=name+"@example.org",password="test-password"))).json()
                tokens.append(account["access_token"])
                ids.append(account["profile"]["id"])
            async def call(i,action=None,status=200,**options):
                response=await client.request("POST" if action else "GET","odd-signal",
                    headers={"Authorization":"Bearer "+tokens[i]},
                    json=dict(action=action,**options) if action else None)
                assert response.status_code==status,response.text
                return response.json()
            async def expire():
                await game.rooms.update_one({"code":code},{"$set":{"until":datetime.utcnow()-timedelta(seconds=1)}})
                return await call(0)
            async def coins():
                return [(await db.users.find_one({"_id":ObjectId(uid)}))["coins"] for uid in ids]

            await call(0,"host",400,fee=11)
            for fee,finish in [(10,"caught"),(20,"draw"),(0,"escaped")]:
                start=await coins()
                code=(await call(0,"host",fee=fee))["code"]
                await call(0,"start",409,code=code)
                await call(1,"join",400,code=code,fee=100)
                for i in [1,2]:
                    await call(i,"join",code=code,fee=fee)
                await call(1,"start",409,code=code)
                assert await coins()==start
                await call(0,"start",code=code)
                await call(0,"start",409,code=code)
                assert await coins()==[c-fee for c in start[:3]]+start[3:]
                assert await call(3) is None
                hidden = await call(1)
                assert hidden["flipped"] == [] and "role" not in hidden
                from routes.odd_signal import status
                listener = asyncio.create_task(status({"_id":ids[1]}, code, hidden["rev"]))
                await asyncio.sleep(0)
                await call(0,"flip",code=code)
                update = await asyncio.wait_for(listener,1)
                assert update["flipped"] == [ids[0]] and "role" not in update
                assert (await call(0,"flip",code=code))["flipped"] == [ids[0]]
                assert "spy" not in update and "word" not in update
                await call(3,"flip",409,code=code)
                roles=[await call(i,"flip",code=code) for i in range(3)]
                assert len(roles[-1]["flipped"])==3
                assert all("spy" not in r and "word" not in r for r in roles)
                spy,=[i for i,r in enumerate(roles) if r["role"]=="Spy"]
                assert len(set(r["role"] for r in roles))==2
                assert (await expire())["phase"]=="turn"
                await call(2,"say",409,code=code,turn=0,text="early")
                board_listener = asyncio.create_task(status({"_id": ids[0]}, code, (await call(0))["rev"]))
                await asyncio.sleep(0)
                await call(2,"chat",code=code,text="Hello")
                board_update = await asyncio.wait_for(board_listener,1)
                assert board_update["messages"][-1]["uid"] == ids[2]
                assert board_update["messages"][-1]["at"] > 0
                assert board_update["players"][2]["photo"].startswith("/api/static/avatars/")
                assert not game.watchers
                board = await call(0)
                assert board["turn"]==0 and board["messages"][0]["text"]=="Hello"
                for t in range(6):
                    result=await call(((t+1)//2)%3,"say",code=code,turn=t,text="Clue")
                assert result["phase"]=="chat"
                assert len((await call(1,"chat",code=code,turn=6,text="Discuss"))["messages"])==8
                assert (await expire())["phase"]=="vote"
                await call(0,"vote",409,code=code,target=ids[0])
                target=spy if finish=="caught" else (spy+1)%3
                for i in range(3):
                    choice=(i+1)%3 if finish=="draw" or target==i else target
                    result=await call(i,"vote",code=code,target=ids[choice])
                    await call(i,"vote",409,code=code,target=ids[choice])
                assert result["phase"]=="result"
                assert result["verdict"]=={"caught":"Spy caught","draw":"Draw","escaped":"Spy escaped"}[finish]
                assert sum(await coins())==sum(start)
                if finish=="draw":
                    assert await coins()==start
                    assert await db.coin_transactions.count_documents({"type":"odd_entry","refunded":True})==3
                for i in range(3):
                    assert (await call(i))["verdict"]==result["verdict"]
                    await call(i,"leave",code=code)
            assert await db.game_results.count_documents({"game":"Odd Signal"})==3
            tables=await asyncio.gather(*(call(i,"find") for i in range(4)))
            assert all(t["fee"]==0 and t["code"]==tables[0]["code"] for t in tables)
            code=tables[0]["code"]
            await call(0,"leave",code=code)
            assert (await call(1))["players"][0]["id"]==ids[1]
            await call(1,"start",code=code)
            for _ in range(8):
                await game.rooms.update_one({"code":code},{"$set":{"until":datetime.utcnow()-timedelta(seconds=1)}})
                await call(1)
            assert (await call(1))["phase"]=="vote"
            await asyncio.gather(*(call(i,"vote",code=code,target=ids[1+i%3]) for i in range(1,4)))
            assert (await call(1))["verdict"]=="Draw"
            assert await db.game_results.count_documents({"game":"Odd Signal"})==4
    await server.app.router.shutdown()


if __name__=="__main__":
    asyncio.run(scenario())
