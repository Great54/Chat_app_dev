"""Run against a disposable local MongoDB replica set with --replSet gameTest --port 27918."""
import asyncio
import os
import secrets
import sys
from datetime import datetime
from pathlib import Path
from uuid import uuid4
import httpx
from bson import ObjectId


async def main():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ.update(MONGO_URL="mongodb://127.0.0.1:27918/?replicaSet=gameTest&serverSelectionTimeoutMS=5000",
                      DB_NAME="game_check_"+uuid4().hex, SECRET_KEY=secrets.token_hex(40),
                      RESEND_API_KEY="", SENDER_EMAIL="")
    import server
    from shared import db, client
    from routes import canyon
    from routes.shelter_run import Match, Runner
    from routes.match_state import shelter_run

    await server.app.router.startup()
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),
                                     base_url="https://localhost/api/") as api:
            async def call(path, token=None, body=None, status=200):
                res=await api.request("GET" if body is None else "POST",path,json=body,
                    headers={"Authorization":"Bearer "+token} if token else {})
                assert res.status_code==status, (path,res.status_code,res.text[:200])
                return res.json()

            async def register(name):
                data=await call("auth/register",body=dict(username=name,displayName=name,
                      email=name+"@example.org",password=secrets.token_hex(16)))
                return data["access_token"],data["profile"]["id"]
            (a,uid),(b,peer),(c,_)= [await register(name) for name in ("gameone","gametwo","gamethree")]

            for game in ("higher_card","dice_roll"):
                t=dict(game=game,choice=2,requestId=uuid4().hex,entry=0,guestChoice=5)
                response=await call("duels",a,t)
                assert response==await call("duels",a,t)
                assert response["delta"]==0
                await call("duels",a,dict(t,requestId=uuid4().hex,entry=10),400)
                first=dict(game=game,choice=9,requestId=uuid4().hex,entry=10)
                second=dict(first,choice=4,requestId=uuid4().hex)
                assert (await call("duels",a,first))["waiting"]
                bet=await call("duels",b,second)
                result=await call("duels",a,first)
                assert result["first"]==bet["second"] and result["delta"]==-bet["delta"]
                assert await call("duels",b,second)==bet
            assert await db.game_results.count_documents({})==4
            from shared import notification_connections
            notification_connections[uid]=[object()]
            table=await call("friendly-tables",a,dict(matchName="Private",gameType="higher_card",entryCoins=0))
            notification_connections.pop(uid)
            private=dict(game="higher_card",choice=3,requestId=uuid4().hex,entry=0,code=table["code"])
            await call("duels",b,dict(private,entry=10),409)
            assert (await call("duels",b,private))["waiting"]
            assert (await call("duels",a,private))["opponent"]=="gametwo"
            print("Card and dice results, private table, entry rules, retries and balances passed")
            class Driver:
                async def send_json(self,data):
                    self.result=data
                async def close(self):
                    pass
            drivers=[dict(ws=Driver(),uid=u,gone=False,lane=i,nitro=False,
                          state=dict(speed=69,x=i,d=6999-i*100,fuel=100,model=i))
                     for i,u in enumerate((uid,peer))]
            for fee in [0,10]:
                for i,driver in enumerate(drivers):
                    driver["state"]=dict(speed=69,x=i,d=6999-i*100,fuel=100,model=i)
                await canyon.race(drivers,fee)
                assert drivers[0]["ws"].result["winner"]==0
            try:
                await canyon.debit([drivers[0],dict(uid=str(ObjectId()))],10)
            except ValueError:
                pass
            else:
                raise AssertionError("Charge against missing account succeeded")
            assert not await db.canyon_pools.count_documents({})
            pool=await canyon.debit(drivers,10)
            await canyon.recover_interrupted_races()
            await canyon.settle(pool,0)
            assert not await db.canyon_pools.count_documents({})
            balances=[(await call("auth/me",t))["coins"] for t in [a,b]]
            assert sum(balances)==200, balances
            ids=(await db.users.insert_many([dict(coins=100,username="racer"+str(i),
                 email="racer"+str(i)+"@example.org") for i in range(13)])).inserted_ids
            pack=[dict(ws=Driver(),uid=str(u),gone=False,lane=0,nitro=False,
                       state=dict(speed=69,x=0,d=6999-i*9,fuel=100,model=i%4))
                  for i,u in enumerate(ids)]
            pack[-1]["state"]["d"] = 3000
            await canyon.race(pack,10)
            assert pack[-1]["state"]["place"] == 13
            assert pack[-1]["state"]["d"] < 3300
            assert pack[-2]["state"]["d"] >= 7000
            assert pack[0]["ws"].result["winner"]==0
            assert pack[0]["ws"].result["pool"]==130
            assert [(await db.users.find_one({"_id":u}))["coins"] for u in ids]==[220]+[90]*12
            assert sorted(p["state"]["place"] for p in pack)==list(range(1,14))
            print("13-driver payout and standings passed")
            print("Race results, transactional payout, restart refund and coin conservation passed")
            match=Match(players={uid:Runner(0,0,"Player","dragon")},phase="finished")
            shelter_run.record_finish(match)
            await shelter_run.checkpoint(0)
            await shelter_run.checkpoint(0)
            assert await db.game_results.count_documents({"game":"Nightfall Arena"})==1
            room=(await call("rooms",a))[0]["id"]
            for token in [a,b]:
                await call("rooms/"+room+"/join",token,{})
            game=await call("rooms/"+room+"/games",a,dict(gameType="dice_roll"))
            await call("games/"+game["id"]+"/join",b,{})
            await db.game_sessions.update_one({"_id":ObjectId(game["id"])},{"$set":{"expiresAt":datetime.utcnow()}})
            assert (await call("games/"+game["id"],a))["status"]=="completed"
            tournament=await call("rooms/"+room+"/tournaments",a,dict(gameType="card_higher",size=2,entryFee=5))
            assert (await call("tournaments/"+tournament["id"]+"/join",b,{}))["status"]=="completed"
            await call("shop/daily-spin",a,{})
            await call("shop/daily-spin",a,{},409)
            await call("games/spin-wheel",a,{})
            await call("games/card-game/draw",a,{})
            rows=await call("game-history",a)
            assert len(rows)==13,rows
            assert (await call("auth/me",a))["coins"]==100+sum(row["delta"] for row in rows),rows
            assert not await call("game-history",c)
            await call("game-history",status=403)
            print("Nightfall, room sessions, tournaments and history isolation passed")
    finally:
        await client.drop_database(db.name)
        await server.app.router.shutdown()


if __name__=="__main__":
    asyncio.run(main())
