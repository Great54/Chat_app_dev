import json
from pathlib import Path

from shared import (
    api_router,
    datetime,
    db,
)

# ==================== INITIALIZATION ====================

COUNTRIES = json.loads((Path(__file__).resolve().parents[1] / "country-rooms.json").read_text(encoding="utf-8"))


async def ensure_country_rooms():
    for country in COUNTRIES:
        await db.rooms.update_one(
            {"roomName": country["name"]},
            {"$setOnInsert": {
                "roomCategory": "Country",
                "roomDescription": country["bio"],
                "maxCapacity": 36,
                "currentUserCount": 0,
                "createdBy": "system",
                "createdAt": datetime.utcnow(),
            }},
            upsert=True,
        )


@api_router.post("/init/rooms")
async def initialize_rooms():
    """Initialize / upsert default rooms with banner images."""
    # Banner = card / outside thumbnail. Background = soft light interior image.
    default_rooms = [
        {
            "roomName": "World Vibez",
            "roomCategory": "World Vibez",
            "roomDescription": "Connect with people from around the world",
            "roomBanner": "https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1502082553048-f009c37129b9?w=900&q=60",
        },
        {
            "roomName": "Games Hub",
            "roomCategory": "Games",
            "roomDescription": "Discuss your favorite games",
            "roomBanner": "https://images.unsplash.com/photo-1542751371-adc38448a05e?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1606639386377-e89bcf2dbb44?w=900&q=60",
        },
        {
            "roomName": "BTS Army",
            "roomCategory": "BTS",
            "roomDescription": "For BTS fans worldwide",
            "roomBanner": "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1499415479124-43c32433a620?w=900&q=60",
        },
        {
            "roomName": "Harry Potter Fans",
            "roomCategory": "Harry Potter",
            "roomDescription": "Welcome to Hogwarts",
            "roomBanner": "https://images.unsplash.com/photo-1551269901-5c5e14c25df7?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1519074069444-1ba4fff66d16?w=900&q=60",
        },
        {
            "roomName": "Hindi",
            "roomCategory": "Language",
            "roomDescription": "Hindi mein baatchit karne wali jagah",
            "roomBanner": "https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1582719188393-bb71ca45dbb9?w=900&q=60",
        },
        {
            "roomName": "Party",
            "roomCategory": "Vibe",
            "roomDescription": "Let the party never stop",
            "roomBanner": "https://images.unsplash.com/photo-1530103862676-de8c9debad1d?w=600&q=70",
            "roomBackground": "https://images.unsplash.com/photo-1496843916299-590492c751f4?w=900&q=60",
        },
        {
            "roomName": "Birthday",
            "roomCategory": "Vibe",
            "roomDescription": "Celebrate birthdays together",
            "roomBanner": "/api/static/rooms/birthday.png",
            "roomBackground": "https://images.unsplash.com/photo-1558636508-e0db3814bd1d?w=900&q=60",
        },
    ]

    now = datetime.utcnow()
    for r in default_rooms:
        await db.rooms.update_one(
            {"roomName": r["roomName"]},
            {
                "$set": {
                    "roomCategory": r["roomCategory"],
                    "roomDescription": r["roomDescription"],
                    "roomBanner": r["roomBanner"],
                    "roomBackground": r["roomBackground"],
                    "maxCapacity": 36,
                },
                "$setOnInsert": {
                    "roomName": r["roomName"],
                    "currentUserCount": 0,
                    "createdBy": "system",
                    "createdAt": now,
                },
            },
            upsert=True,
        )
    await ensure_country_rooms()
    return {"message": "Default rooms initialized", "count": len(default_rooms) + len(COUNTRIES)}
