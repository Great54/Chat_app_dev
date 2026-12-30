"""Isolate the service import so the mock client never replaces other suites' database."""
import asyncio
import os
from pathlib import Path
import subprocess
import sys
import time


def test_sync():
    subprocess.run([sys.executable, __file__], check=True, cwd=Path(__file__).resolve().parents[1])


async def scenario():
    import httpx
    import motor.motor_asyncio
    import mongomock_motor

    sys.path.insert(0, os.getcwd())
    motor.motor_asyncio.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
    os.environ["MONGO_URL"] = "mongodb://localhost"
    os.environ.update(GMAIL_CLIENT_ID="", GMAIL_CLIENT_SECRET="", GMAIL_REFRESH_TOKEN="", SECRET_KEY="offline-test-only-" + "a"*32, RESEND_API_KEY="test", SENDER_EMAIL="test@example.org")
    import server

    app = server.app
    await app.router.startup()
    assert not any(any(word in r.path for word in ("payment", "webhook", "vip/purchase", "razorpay")) for r in app.routes)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/") as client:
        async def request(path, token=None, body=None, status=200):
            headers = {"Authorization": "Bearer " + token} if token else {}
            response = await client.request("GET" if body is None else "POST", path, headers=headers, json=body)
            assert response.status_code == status, response.text
            return response.json()

        for key, sender in [("", ""), ("test", ""), ("", "test@example.org"), ("test", "test@example.org")]:
            os.environ.update(RESEND_API_KEY=key, SENDER_EMAIL=sender)
            health = await request("health")
            assert health["mail"] == {"keyPresent": bool(key), "senderSet": bool(sender)}
            assert health["status"] == ("ok" if key and sender else "degraded")
            assert health["arena"]["workers"] == 1

        async def register(name):
            data = dict(username=name, email=name+"@example.org", password="test-password", displayName=name)
            registration = await request("auth/register", body=data)
            token = registration["access_token"]
            profile = registration["profile"]
            assert profile == await request("auth/me", token)
            assert "password" not in profile and profile["username"] == name
            await request("auth/register", body=data, status=400)
            return token, profile["id"]

        a, alice = await register("alice")
        b, bob = await register("bob")
        c, _ = await register("charlie")
        second = (await request("auth/login", body=dict(identifier="bob", password="test-password")))["access_token"]
        from unittest.mock import AsyncMock, patch
        import shared
        from base64 import urlsafe_b64decode
        with patch.dict(os.environ, GMAIL_CLIENT_ID="id", GMAIL_CLIENT_SECRET="secret", RESEND_API_KEY=""):
            assert (await request("health"))["status"] == "degraded"
            os.environ["GMAIL_REFRESH_TOKEN"] = "refresh"
            assert (await request("health"))["status"] == "ok"
            configured, sender = shared.recovery_settings()
            assert configured and sender == "gencvibez.support@gmail.com"
            def reply(status, body):
                return httpx.Response(status, json=body, request=httpx.Request("POST", "https://test"))
            with patch.object(shared, "SENDER_EMAIL", sender), patch.object(httpx.AsyncClient, "post", side_effect=[
                reply(200, {"access_token": "access"}), reply(200, {"id": "sent"}), reply(401, {})
            ]) as post:
                assert await shared.send_reset_otp_email("user@example.org", "123456")
                raw = urlsafe_b64decode(post.call_args.kwargs["json"]["raw"])
                assert b"To: user@example.org" in raw and sender.encode() in raw
                assert not await shared.send_reset_otp_email("user@example.org", "123456")

        from shared import notification_connections, db, manager
        await db.rooms.delete_one({"roomName": "Indonesia"})
        await db.rooms.update_one({"roomName": "India"}, {"$set": {"roomDescription": "Host bio"}})
        await server._ensure_initial_rooms()
        await server._ensure_initial_rooms()
        countries = [r for r in await request("rooms") if r["roomCategory"] == "Country"]
        assert sorted(r["roomName"] for r in countries) == ["India", "Indonesia", "Pakistan", "Philippines"]
        assert next(r for r in countries if r["roomName"] == "India")["roomDescription"] == "Host bio"
        from bson import ObjectId
        from types import SimpleNamespace
        with patch("routes.accounts.send_reset_otp_email", new_callable=AsyncMock, return_value=True) as mail:
            for lookup, address in [({"username":"ALICE"}, "alice@example.org"), ({"email":"charlie@example.org"}, "charlie@example.org")]:
                await request("auth/forgot-password", body=lookup)
                recipient, code = mail.await_args.args
                assert recipient == address
                reset = dict(**lookup, token=code, new_password="updated-password")
                await request("auth/reset-password", body=reset)
                await request("auth/reset-password", body=reset, status=400)
                await request("auth/login", body=dict(identifier=address, password="updated-password"))
            await request("auth/forgot-password", body={"username":"alice","email":"bob@example.org"})
            assert mail.await_count == 2
        with patch("routes.accounts.SENDER_EMAIL", ""):
            await request("auth/forgot-password", body={"username":"alice"}, status=503)
        table = dict(matchName="Live table", gameType="higher_card", entryCoins=0)
        assert not await request("friendly-tables", b)
        await request("friendly-tables", a, table, 409)
        notification_connections[alice] = {object()}
        row = await request("friendly-tables", a, table)
        assert (await request("friendly-tables?code="+row["code"], b))[0]["hostId"] == alice
        assert not await request("friendly-tables?code=UNKNOWN", b)
        await db.users.update_one({"_id":ObjectId(alice)},{"$set":{"pointsEarned":12}})
        assert (await request("leaderboard/points?online=true",b))[0]["id"] == alice
        notification_connections.clear()
        assert not await request("friendly-tables", b)
        assert not await request("leaderboard/points?online=true",b)
        assert (await request("friends/by-username/alice",b))["id"] == alice
        rid = (await request("rooms",a))[0]["id"]
        await request("rooms/"+rid+"/join",a,{})
        assert not await request("rooms/"+rid+"/members",b)
        manager.active_connections[rid]=[SimpleNamespace(state=SimpleNamespace(account_id=alice))]
        assert (await request("rooms/"+rid+"/members",b))[0]["userId"]==alice
        manager.active_connections.clear()
        assert not await request("rooms/"+rid+"/members",b)
        copy = dict(copyId="old", itemId="moon", expiresAt=int(time.time()*1000)+600000)
        old = {"collection": dict(charms=["princess"], inlays=[copy]),
               "messages": [{"id": "old", "from": {"id": bob}, "to": {"id": alice},
                             "sentAt": 100, "text": "legacy", "read": True}]}
        for _ in range(2):
            await request("device-import", a, old)
        assert len(await request("private-messages", a)) == 1
        assert not await request("private-messages", b)
        await request("device-import", b, {"collection": dict(charms=["princess"], inlays=[])})
        await request("equipment", b, {"featuredCharm": "princess"})
        transfer = dict(recipientId=bob, charmId="princess", itemCopyId="old")
        gift = await request("companion-gifts", a, transfer)
        await request("companion-gifts", a, transfer, 409)
        assert not (await request("equipment", a))["inlays"]
        assert (await request("companion-gifts", second))[0]["id"] == gift["id"]
        assert (await request("equipment", second))["inlays"][0]["copyId"] == gift["id"]
        assert not await request("companion-gifts", c)
        await request("equipment", second, dict(featuredCharm="princess", charmInlays={"princess": "moon"}))
        assert (await request("equipment/"+bob, a))["charmInlays"]["princess"] == "moon"
        msg = await request("private-messages", a, {"to": bob, "text": "hello"})
        assert (await request("private-messages", second))[0]["text"] == "hello"
        await request("private-messages", b, {"readIds": [msg["id"]]})
        assert (await request("private-messages", a))[-1]["read"]
        assert not await request("private-messages", c)
        await request("boards", a, dict(action="create", roomId="room-world", text="hi", id="test"))
        post = (await request("boards", b))[0]
        await request("boards", b, dict(action="like", id=post["id"]))
        await request("boards", b, dict(action="comment", id=post["id"], text="reply"))
        result = (await request("boards", a))[0]
        assert result["likesCount"] == 1 and not result["likedByMe"]
        assert result["comments"][0]["authorId"] == bob
    await app.router.shutdown()


if __name__ == "__main__":
    asyncio.run(scenario())
