from fastapi import FastAPI, APIRouter, HTTPException, Depends, WebSocket, WebSocketDisconnect, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from datetime import datetime, timedelta
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, EmailStr, Field
from passlib.context import CryptContext
from jose import JWTError, jwt
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
import hashlib
import hmac
import secrets
import os
import logging
from pathlib import Path
import random
import json
import asyncio
import time

import resend

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ.get('DB_NAME', 'genc_vibez')]

# Security
SECRET_KEY = os.environ.get('SECRET_KEY', 'your-secret-key-change-in-production')
if os.getenv("RENDER") == "true" and len(os.environ.get("SECRET_KEY", "")) < 32:
    raise RuntimeError("Configure a private SECRET_KEY of at least 32 characters before deploying.")
ALGORITHM = "HS256"
USERNAME_COLLATION = {"locale": "en", "strength": 2}
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

# Default profile avatars — assigned randomly to new users on signup.
# Files live under /app/backend/static/avatars and are served at
# /api/static/avatars/<name>.png via the StaticFiles mount below.
DEFAULT_AVATAR_FILES = [
    "default-1-panda.png",
    "default-2-corgi.png",
    "default-3-alien.png",
]

import httpx
from email.message import EmailMessage
from base64 import urlsafe_b64encode


def gmail_credentials():
    return {key: os.getenv("GMAIL_" + key.upper(), "").strip()
            for key in ("client_id", "client_secret", "refresh_token")}


def recovery_settings():
    gmail = gmail_credentials()
    if any(gmail.values()):
        return all(gmail.values()), "gencvibez.support@gmail.com"
    return bool(os.getenv("RESEND_API_KEY", "").strip()), os.getenv("SENDER_EMAIL", "").strip()


async def send_gmail(recipient, subject, html, credentials):
    message = EmailMessage()
    message["From"] = f"GenC Vibez <{SENDER_EMAIL}>"
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(html, subtype="html")
    async with httpx.AsyncClient(timeout=10) as client:
        token = await client.post("https://oauth2.googleapis.com/token",
                                  data={**credentials, "grant_type": "refresh_token"})
        token.raise_for_status()
        response = await client.post(
            f"https://gmail.googleapis.com/gmail/v1/users/{SENDER_EMAIL}/messages/send",
            headers={"Authorization": "Bearer " + token.json()["access_token"]},
            json={"raw": urlsafe_b64encode(message.as_bytes()).decode("ascii")},
        )
        response.raise_for_status()
        return bool(response.json().get("id"))



RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "").strip()
MAIL_CONFIGURED, SENDER_EMAIL = recovery_settings()
if RESEND_API_KEY:
    resend.api_key = RESEND_API_KEY


def pick_random_default_avatar() -> str:
    """Return a server-relative URL for a random default avatar."""
    return f"/api/static/avatars/{random.choice(DEFAULT_AVATAR_FILES)}"


async def send_reset_otp_email(recipient_email: str, otp: str) -> bool:
    """Send the six-digit recovery code through the configured mail provider."""
    if not MAIL_CONFIGURED or not SENDER_EMAIL:
        logger.warning("Password recovery email delivery is unconfigured.")
        return False

    html = f"""
    <!doctype html>
    <html>
      <body style="margin:0;padding:0;background:#0b0820;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#fff;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0820;padding:32px 0;">
          <tr><td align="center">
            <table role="presentation" width="440" cellpadding="0" cellspacing="0" style="background:#15102e;border-radius:18px;padding:28px;">
              <tr><td style="text-align:center;">
                <div style="color:#ff2e5b;font-size:11px;letter-spacing:3px;font-weight:800;">GENC VIBEZ</div>
                <h1 style="color:#fff;font-size:22px;margin:8px 0 4px;">Reset your password</h1>
                <p style="color:#b9b3d6;font-size:14px;margin:0 0 18px;">Use this one-time code to finish resetting your password. It expires in 15 minutes.</p>
                <div style="background:rgba(255,46,91,0.10);border:1px solid rgba(255,46,91,0.55);border-radius:14px;padding:18px 12px;margin:6px 0 18px;">
                  <div style="font-size:36px;letter-spacing:10px;font-weight:900;color:#ffcd3d;">{otp}</div>
                </div>
                <p style="color:#7f7aa3;font-size:11px;line-height:1.5;margin:0;">If you didn't request this, you can safely ignore this email — your account stays secure.</p>
              </td></tr>
            </table>
            <div style="color:#5a5078;font-size:11px;margin-top:14px;">Sent by GenC Vibez · do not reply</div>
          </td></tr>
        </table>
      </body>
    </html>
    """
    params = {
        "from": SENDER_EMAIL,
        "to": [recipient_email],
        "subject": "Your GenC Vibez password reset code",
        "html": html,
    }
    try:
        credentials = gmail_credentials()
        if any(credentials.values()):
            return await send_gmail(recipient_email, params["subject"], html, credentials)
        # resend SDK is sync — run in a thread so we don't block the event loop
        await asyncio.to_thread(resend.Emails.send, params)
        return True
    except Exception:
        logger.error("Password recovery email delivery failed.")
        return False



# Create the main app
app = FastAPI(title="GenC Vibez API")
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# WebSocket connection manager
class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, room_id: str):
        if room_id not in self.active_connections:
            self.active_connections[room_id] = []
        self.active_connections[room_id].append(websocket)

    def disconnect(self, websocket: WebSocket, room_id: str):
        if room_id in self.active_connections:
            self.active_connections[room_id].remove(websocket)
            if not self.active_connections[room_id]:
                self.active_connections.pop(room_id, None)

    async def broadcast(self, room_id: str, message: dict):
        if room_id in self.active_connections:
            for connection in tuple(self.active_connections[room_id]):
                try:
                    await connection.send_json(message)
                except Exception:
                    pass

manager = ConnectionManager()
notification_connections: dict[str, set[WebSocket]] = {}


async def send_notification_event(user_id: str):
    async def send(socket):
        try:
            await asyncio.wait_for(socket.send_json({"type": "notifications_changed"}), timeout=2)
        except (RuntimeError, OSError, TimeoutError, WebSocketDisconnect):
            pass

    await asyncio.gather(*(send(socket) for socket in tuple(notification_connections.get(user_id, ()))))


# ==================== MODELS ====================

class PyObjectId(ObjectId):
    @classmethod
    def __get_validators__(cls):
        yield cls.validate

    @classmethod
    def validate(cls, v):
        if not ObjectId.is_valid(v):
            raise ValueError("Invalid objectid")
        return ObjectId(v)

    @classmethod
    def __get_pydantic_json_schema__(cls, field_schema):
        field_schema.update(type="string")

class UserRegister(BaseModel):
    email: EmailStr
    password: str
    username: str
    displayName: str

class UserLogin(BaseModel):
    identifier: str  # email OR username
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str

class ForgotPasswordRequest(BaseModel):
    email: EmailStr | None = None
    username: str | None = None

class ResetPasswordRequest(ForgotPasswordRequest):
    token: str
    new_password: str

class RoomActivity(BaseModel):
    """Model for room activity feed items"""
    id: str
    roomId: str
    activityType: str  # "post_created", "post_liked", "user_joined", "vip_purchased", "vip_gifted"
    actorId: str
    actorName: str
    actorPhoto: Optional[str] = None
    actorVipTier: Optional[str] = None
    targetId: Optional[str] = None  # For likes: post ID, for gifts: recipient user ID
    targetName: Optional[str] = None  # For gifts: recipient name
    targetPhoto: Optional[str] = None
    metadata: Optional[dict] = None  # Additional data like post text preview, vip tier
    createdAt: datetime

class UserProfile(BaseModel):
    id: str
    email: str
    username: str
    displayName: str
    photoUrl: Optional[str] = None
    bannerUrl: Optional[str] = None
    bio: Optional[str] = ""
    coins: int = 0
    vipTier: Optional[str] = None  # None | "pro" | "elite"
    vouchers: int = 0
    currentRoomId: Optional[str] = None
    onlineStatus: bool = True
    lastSeen: datetime
    createdAt: datetime
    # VIP Pro customizations
    vipBadgeId: Optional[str] = None
    auraType: Optional[str] = None  # glow | sparkle | frame | smoke
    auraColor: Optional[str] = None
    chatColor: Optional[str] = None
    usernameColor: Optional[str] = None
    pmBoxColor: Optional[str] = None
    enlargedAvatar: bool = False
    vipProMonthlyGrantAt: Optional[datetime] = None

class VipProSettings(BaseModel):
    vipBadgeId: Optional[str] = None
    auraType: Optional[str] = None
    auraColor: Optional[str] = None
    chatColor: Optional[str] = None
    usernameColor: Optional[str] = None
    pmBoxColor: Optional[str] = None
    enlargedAvatar: Optional[bool] = None

class UpdateProfile(BaseModel):
    displayName: Optional[str] = None
    photoUrl: Optional[str] = None
    bannerUrl: Optional[str] = None
    bio: Optional[str] = None

class DirectMessage(BaseModel):
    receiverId: str
    messageText: str

class DirectMessageResponse(BaseModel):
    id: str
    senderId: str
    senderName: str
    senderPhoto: Optional[str] = None
    receiverId: str
    messageText: str
    createdAt: datetime
    readStatus: bool = False

VIP_TIERS_CONFIG = {
    "pro": {
        "id": "pro",
        "name": "VIP Pro",
        "price": 1000,
        "bonusCoins": 500,
        "voucherDiscount": 10,
        "vouchers": 3,
        "perks": [
            "+500 bonus coins instantly",
            "3 shopping vouchers (10% off)",
            "Golden username badge",
            "Enlarged profile avatar",
            "VIP crown on profile",
        ],
    },
    "elite": {
        "id": "elite",
        "name": "VIP Elite",
        "price": 2500,
        "bonusCoins": 1500,
        "voucherDiscount": 25,
        "vouchers": 8,
        "perks": [
            "+1500 bonus coins instantly",
            "8 premium vouchers (25% off)",
            "Rainbow gradient username",
            "XL avatar with diamond border",
            "Priority game host slots",
            "Exclusive Elite-only emotes",
        ],
    },
}

class RoomCreate(BaseModel):
    roomName: str
    roomCategory: str
    roomDescription: str
    roomBanner: Optional[str] = None

class Room(BaseModel):
    id: str
    roomName: str
    roomCategory: str
    roomDescription: str
    roomBanner: Optional[str] = None
    roomBackground: Optional[str] = None  # Soft/light interior background image
    maxCapacity: int = 36
    currentUserCount: int = 0
    createdBy: str
    createdAt: datetime

class MessageCreate(BaseModel):
    messageText: str

class Message(BaseModel):
    id: str
    roomId: str
    senderId: str
    senderName: str
    senderPhoto: Optional[str] = None
    messageText: str
    createdAt: datetime
    reactions: List[dict] = []

class FriendRequest(BaseModel):
    receiverId: str

class ReportPayload(BaseModel):
    reason: str
    details: Optional[str] = ""

class GiftSendPayload(BaseModel):
    receiverId: str
    giftId: str
    message: Optional[str] = ""

# VIP Pro Badge collection (32 badges) - emoji-based for zero asset cost
VIP_PRO_BADGES = [
    {"id": "badge_lady_vip",   "label": "Lady VIP",     "emoji": "👸",  "bg": "#7c2d12"},
    {"id": "badge_octopus",    "label": "Octopus",      "emoji": "🐙",  "bg": "#581c87"},
    {"id": "badge_skull",      "label": "Skull King",   "emoji": "💀",  "bg": "#1f1f1f"},
    {"id": "badge_bunny",      "label": "Bunny",        "emoji": "🐰",  "bg": "#78350f"},
    {"id": "badge_flowers",    "label": "Flowers",      "emoji": "💐",  "bg": "#86198f"},
    {"id": "badge_cat",        "label": "Cat",          "emoji": "🐱",  "bg": "#a16207"},
    {"id": "badge_giraffe",    "label": "Cool Giraffe", "emoji": "🦒",  "bg": "#854d0e"},
    {"id": "badge_umbrella",   "label": "Magic Umbrella","emoji": "☂️", "bg": "#3730a3"},
    {"id": "badge_detective",  "label": "Detective",    "emoji": "🕵️", "bg": "#171717"},
    {"id": "badge_angel",      "label": "Guardian",     "emoji": "👼",  "bg": "#a16207"},
    {"id": "badge_otter",      "label": "Otter",        "emoji": "🦦",  "bg": "#1e40af"},
    {"id": "badge_witch",      "label": "Witch",        "emoji": "🧙",  "bg": "#581c87"},
    {"id": "badge_heart",      "label": "Sweet Heart",  "emoji": "💗",  "bg": "#fce7f3"},
    {"id": "badge_demon",      "label": "Dark Demon",   "emoji": "👹",  "bg": "#7f1d1d"},
    {"id": "badge_puppy",      "label": "Puppy",        "emoji": "🐶",  "bg": "#fde68a"},
    {"id": "badge_tiger",      "label": "Tiger Cub",    "emoji": "🐯",  "bg": "#fbbf24"},
    {"id": "badge_cross",      "label": "Blessed",      "emoji": "✝️", "bg": "#fbcfe8"},
    {"id": "badge_sword",      "label": "Ice Sword",    "emoji": "⚔️", "bg": "#1e3a8a"},
    {"id": "badge_dog_cool",   "label": "Cool Dog",     "emoji": "🐕",  "bg": "#1e293b"},
    {"id": "badge_frog",       "label": "Rainbow Frog", "emoji": "🐸",  "bg": "#15803d"},
    {"id": "badge_rabbit_punk","label": "Punk Rabbit",  "emoji": "🐇",  "bg": "#0f172a"},
    {"id": "badge_bear",       "label": "Hoodie Bear",  "emoji": "🐻",  "bg": "#0e7490"},
    {"id": "badge_phoenix",    "label": "Phoenix",      "emoji": "🔥",  "bg": "#9a3412"},
    {"id": "badge_rose",       "label": "Rose VIP",     "emoji": "🌹",  "bg": "#831843"},
    {"id": "badge_chest",      "label": "Treasure",     "emoji": "💰",  "bg": "#78350f"},
    {"id": "badge_easter",     "label": "Easter Bunny", "emoji": "🐇",  "bg": "#fef3c7"},
    {"id": "badge_butterfly",  "label": "Butterfly VIP","emoji": "🦋",  "bg": "#7f1d1d"},
    {"id": "badge_shark",      "label": "Shark VIP",    "emoji": "🦈",  "bg": "#0ea5e9"},
    {"id": "badge_bird",       "label": "Kingfisher",   "emoji": "🐦",  "bg": "#0c4a6e"},
    {"id": "badge_mubarak",    "label": "Mubarak",      "emoji": "🕌",  "bg": "#713f12"},
    {"id": "badge_moon",       "label": "Moon VIP",     "emoji": "🌙",  "bg": "#1e3a8a"},
    {"id": "badge_crown",      "label": "Royal Crown",  "emoji": "👑",  "bg": "#3f3f46"},
]

# VIP Elite Badge collection (16 premium badges, distinct from Pro)
VIP_ELITE_BADGES = [
    {"id": "elite_diamond_crown", "label": "Diamond Crown",  "emoji": "👑", "bg": "#1e1b4b"},
    {"id": "elite_phoenix",       "label": "Royal Phoenix",  "emoji": "🦅", "bg": "#7c2d12"},
    {"id": "elite_dragon",        "label": "Eternal Dragon", "emoji": "🐉", "bg": "#581c87"},
    {"id": "elite_star",          "label": "Supernova",      "emoji": "🌟", "bg": "#92400e"},
    {"id": "elite_lightning",     "label": "Stormbringer",   "emoji": "⚡", "bg": "#1e3a8a"},
    {"id": "elite_galaxy",        "label": "Galaxy Lord",    "emoji": "🌌", "bg": "#312e81"},
    {"id": "elite_fire",          "label": "Inferno King",   "emoji": "🔥", "bg": "#7f1d1d"},
    {"id": "elite_diamond",       "label": "Diamond Soul",   "emoji": "💎", "bg": "#0c4a6e"},
    {"id": "elite_unicorn",       "label": "Mythic Unicorn", "emoji": "🦄", "bg": "#831843"},
    {"id": "elite_trophy",        "label": "Eternal Trophy", "emoji": "🏆", "bg": "#854d0e"},
    {"id": "elite_lion",          "label": "Lion of Light",  "emoji": "🦁", "bg": "#78350f"},
    {"id": "elite_wizard",        "label": "Arch Wizard",    "emoji": "🧙‍♂️","bg": "#4c1d95"},
    {"id": "elite_rocket",        "label": "Celestial Ride", "emoji": "🚀", "bg": "#0f172a"},
    {"id": "elite_planet",        "label": "Cosmic Planet",  "emoji": "🪐", "bg": "#1e1b4b"},
    {"id": "elite_sword_gold",    "label": "Golden Blade",   "emoji": "🗡️","bg": "#713f12"},
    {"id": "elite_heart_aura",    "label": "Heart of Aura",  "emoji": "💖", "bg": "#831843"},
]

# Tier configuration — scalable: add more tiers / perks here without changing endpoints
VIP_TIER_CONFIG: Dict[str, Dict[str, Any]] = {
    "pro": {
        "label": "VIP Pro",
        "monthlyCoins": 2000,
        "grantIntervalDays": 30,
        "badgeSets": ["pro"],
        "priorityWelcome": False,
        "welcomeMessage": "",
    },
    "elite": {
        "label": "VIP Elite",
        "monthlyCoins": 3500,
        "grantIntervalDays": 30,
        # Elite users may pick from BOTH badge sets
        "badgeSets": ["pro", "elite"],
        "priorityWelcome": True,
        "welcomeMessage": "👑 An Elite member has entered the room — welcome!",
    },
}

def get_tier_config(tier: Optional[str]) -> Optional[Dict[str, Any]]:
    if not tier:
        return None
    return VIP_TIER_CONFIG.get(tier)

def get_allowed_badge_ids(tier: Optional[str]) -> set:
    cfg = get_tier_config(tier)
    if not cfg:
        return set()
    allowed: set = set()
    for key in cfg["badgeSets"]:
        if key == "pro":
            allowed.update(b["id"] for b in VIP_PRO_BADGES)
        elif key == "elite":
            allowed.update(b["id"] for b in VIP_ELITE_BADGES)
    return allowed

# VIP Pro Aura types
VIP_PRO_AURAS = [
    {"id": "none",    "label": "No Aura"},
    {"id": "glow",    "label": "Glow Aura"},
    {"id": "sparkle", "label": "Sparkle Aura"},
    {"id": "frame",   "label": "Frame Aura"},
    {"id": "smoke",   "label": "Smoke Aura"},
]

# Chat / Username / PM Box color palettes
VIP_PRO_COLORS = {
    "chat": [
        "#FF6B6B", "#F59E0B", "#FBCFE8", "#FDBA74", "#FFFFFF",
        "#FEF08A", "#FCA5A5", "#FBBF24", "#E9D5FF", "#FB923C", "#EC4899",
        "#D946EF", "#EF4444", "#DDD6FE", "#FACC15", "#EAB308", "#BEF264",
        "#D6BCFA", "#F472B6", "#CA8A04", "#D946EF", "#A3E635", "#FCA5A5",
        "#C4B5FD", "#CA8A04", "#67E8F9", "#84CC16", "#A7F3D0", "#BAE6FD",
        "#3B82F6", "#34D399", "#22C55E", "#2DD4BF", "#7C3AED", "#67E8F9",
        "#22C55E", "#06B6D4", "#0EA5E9", "#14B8A6", "#10B981",
    ],
    "username": [
        "#FFFFFF", "#FFD700", "#FF6B9D", "#FF6B6B", "#FACC15", "#FB923C",
        "#22D3EE", "#34D399", "#A78BFA", "#F472B6", "#EF4444", "#10B981",
        "#3B82F6", "#EC4899", "#FBBF24", "#06B6D4",
    ],
    "aura": [
        "#FF6B35", "#EC4899", "#FB923C", "#F59E0B", "#FFFFFF",
        "#DDD6FE", "#D9F99D", "#FDE68A", "#FEF08A", "#F59E0B", "#FBCFE8",
        "#CA8A04", "#BEF264", "#FBCFE8", "#D946EF", "#EF4444", "#E5E7EB",
        "#A7F3D0", "#A3E635", "#67E8F9", "#93C5FD", "#A8A29E", "#F9A8D4",
        "#CA8A04", "#A16207", "#DC2626", "#67E8F9", "#C4B5FD", "#D97706",
        "#7C3AED", "#22C55E", "#B91C1C", "#A3E635", "#BE185D", "#B91C1C",
        "#1D4ED8", "#1E3A8A", "#14532D", "#52525B", "#3F3F46",
        "#0F766E", "#0E7490", "#22C55E", "#22D3EE", "#0EA5E9",
    ],
    "pmBox": [
        "#FBCFE8", "#FFFFFF", "#FEF08A", "#FBBF24", "#FB923C",
        "#E9D5FF", "#FECACA", "#D9F99D", "#BEF264", "#D6BCFA",
        "#BEF264", "#FACA15", "#93C5FD", "#A7F3D0", "#BAE6FD", "#BEF264", "#C4B5FD",
    ],
}

VIP_PRO_MONTHLY_COINS = 2000
VIP_PRO_GRANT_INTERVAL_DAYS = 30

async def maybe_grant_vip_pro_monthly(user: dict) -> Optional[int]:
    """If user is VIP Pro/Elite and the configured interval has passed since the last
    monthly grant, award the tier-appropriate coin amount.
    Returns the granted amount, or None if not granted."""
    tier = effective_vip_tier(user)
    cfg = get_tier_config(tier)
    if not cfg:
        return None
    monthly_coins = cfg["monthlyCoins"]
    interval_days = cfg["grantIntervalDays"]
    last_grant = user.get("vipProMonthlyGrantAt")
    now = datetime.utcnow()
    if last_grant and (now - last_grant).days < interval_days:
        return None
    user_id = str(user["_id"])
    reason = f"vip_{tier}_monthly"
    description = f"{cfg['label']} monthly bonus"
    await add_coins(user_id, monthly_coins, reason, description)
    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"vipProMonthlyGrantAt": now}},
    )
    await create_notification({
        "userId": user_id,
        "title": f"💎 {cfg['label']} Monthly Bonus!",
        "body": f"You received {monthly_coins} coins as your {cfg['label']} monthly reward.",
        "type": reason,
        "createdAt": now,
        "readStatus": False,
    })
    return monthly_coins

# Static catalog of gifts (id, name, icon, price in coins)
GIFTS_CATALOG = [
    {"id": "rose",        "name": "Rose",         "icon": "rose",          "price": 10,  "color": "#ec4899"},
    {"id": "heart",       "name": "Heart",        "icon": "heart",         "price": 25,  "color": "#ef4444"},
    {"id": "coffee",      "name": "Coffee",       "icon": "cafe",          "price": 50,  "color": "#a16207"},
    {"id": "cake",        "name": "Birthday Cake","icon": "ice-cream",     "price": 100, "color": "#f59e0b"},
    {"id": "diamond",     "name": "Diamond",      "icon": "diamond",       "price": 250, "color": "#06b6d4"},
    {"id": "crown",       "name": "Royal Crown",  "icon": "trophy",        "price": 500, "color": "#fbbf24"},
    {"id": "rocket",      "name": "Rocket",       "icon": "rocket",        "price": 750, "color": "#8b5cf6"},
    {"id": "sportscar",   "name": "Sports Car",   "icon": "car-sport",     "price": 1500,"color": "#ef4444"},
]

class PredefinedAvatar(BaseModel):
    id: str
    avatarUrl: str
    category: str

# ==================== BOARD POSTS MODELS ====================

class BoardPostCreate(BaseModel):
    text: str
    imageBase64: Optional[str] = None

class BoardCommentCreate(BaseModel):
    text: str

class BoardPostResponse(BaseModel):
    id: str
    roomId: str
    authorId: str
    authorUsername: str
    authorDisplayName: str
    authorPhotoUrl: Optional[str] = None
    authorVipTier: Optional[str] = None
    text: str
    imageBase64: Optional[str] = None
    likesCount: int = 0
    commentsCount: int = 0
    likedByMe: bool = False
    createdAt: datetime

class BoardCommentResponse(BaseModel):
    id: str
    postId: str
    authorId: str
    authorUsername: str
    authorDisplayName: str
    authorPhotoUrl: Optional[str] = None
    authorVipTier: Optional[str] = None
    text: str
    createdAt: datetime

def effective_vip_tier(user: dict) -> str | None:
    now = datetime.now().timestamp()
    paid = user.get("razorpayPaidThrough") or {}
    legacy_tier = user.get("vipTier")
    legacy_expiry = user.get("vipExpiresAt")
    if isinstance(legacy_expiry, datetime) and legacy_expiry <= datetime.utcnow():
        legacy_tier = None
    for tier in ("elite", "pro"):
        if paid.get(tier, 0) > now or legacy_tier == tier:
            return tier
    return None


def _build_user_profile(user: dict) -> UserProfile:
    return UserProfile(
        id=str(user["_id"]),
        email=user["email"],
        username=user["username"],
        displayName=user["displayName"],
        photoUrl=user.get("photoUrl"),
        bannerUrl=user.get("bannerUrl"),
        bio=user.get("bio", ""),
        coins=user.get("coins", 0),
        vipTier=effective_vip_tier(user),
        vouchers=user.get("vouchers", 0),
        currentRoomId=user.get("currentRoomId"),
        onlineStatus=user.get("onlineStatus", True),
        lastSeen=user.get("lastSeen", datetime.utcnow()),
        createdAt=user.get("createdAt", datetime.utcnow()),
        vipBadgeId=user.get("vipBadgeId"),
        auraType=user.get("auraType"),
        auraColor=user.get("auraColor"),
        chatColor=user.get("chatColor"),
        usernameColor=user.get("usernameColor"),
        pmBoxColor=user.get("pmBoxColor"),
        enlargedAvatar=bool(user.get("enlargedAvatar", False)),
        vipProMonthlyGrantAt=user.get("vipProMonthlyGrantAt"),
    )

# ==================== HELPER FUNCTIONS ====================

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password):
    return pwd_context.hash(password)

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str = payload.get("sub")
        if not ObjectId.is_valid(user_id):
            raise HTTPException(status_code=401, detail="Invalid authentication credentials")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid authentication credentials")

    user = await db.users.find_one({"_id": ObjectId(user_id)})
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    user["vipTier"] = effective_vip_tier(user)
    # Serialize ObjectId fields
    user["_id"] = str(user["_id"])
    if user.get("currentRoomId") and ObjectId.is_valid(str(user.get("currentRoomId"))):
        user["currentRoomId"] = str(user["currentRoomId"])
    return dict(user)

def calculate_level(xp: int) -> int:
    return xp // 100

async def add_coins(user_id: str, amount: int, transaction_type: str, description: str, game_id: str | None = None):
    """Add coins to user and log transaction.

    `game_id` (optional) links the transaction to a specific game so the
    abort path can later mark the negative entry-fee row as `refunded:true`,
    which the coins-spent leaderboard then excludes.
    """
    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$inc": {"coins": amount}}
    )
    doc = {
        "userId": user_id,
        "amount": amount,
        "type": transaction_type,
        "description": description,
        "createdAt": datetime.utcnow()
    }
    if game_id:
        doc["gameId"] = game_id
    await db.coin_transactions.insert_one(doc)

async def add_xp(user_id: str, amount: int):
    """Add XP to user and update level"""
    user = await db.users.find_one({"_id": ObjectId(user_id)})
    new_xp = user.get("xp", 0) + amount
    new_level = calculate_level(new_xp)

    await db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"xp": new_xp, "level": new_level}}
    )

async def create_room_activity(
    room_id: str,
    activity_type: str,
    actor_id: str,
    target_id: Optional[str] = None,
    target_name: Optional[str] = None,
    target_photo: Optional[str] = None,
    metadata: Optional[dict] = None
):
    """Create a room activity for the feed.

    Activity types:
    - post_created: User created a new post
    - post_liked: User liked a post
    - user_joined: User joined the room
    - vip_purchased: User purchased VIP
    - vip_gifted: User gifted VIP to another user
    - friend_added: User added someone as friend
    """
    try:
        actor = await db.users.find_one({"_id": ObjectId(actor_id)})
        if not actor:
            return

        activity = {
            "roomId": room_id,
            "activityType": activity_type,
            "actorId": actor_id,
            "actorName": actor.get("displayName", "Unknown"),
            "actorPhoto": actor.get("photoUrl"),
            "actorVipTier": effective_vip_tier(actor),
            "targetId": target_id,
            "targetName": target_name,
            "targetPhoto": target_photo,
            "metadata": metadata or {},
            "createdAt": datetime.utcnow()
        }

        await db.room_activities.insert_one(activity)
    except Exception as e:
        logger.error(f"Failed to create room activity: {e}")

async def _create_activity(
    user_id: str,
    activity_type: str,
    message: str,
    *,
    actor_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    audience: str = "friends",
):
    """Create a feed activity entry.
    user_id  → the subject of the activity (whose feed it shows in by default)
    actor_id → optional: who performed the action (for "X did Y to you" items)
    audience → 'self' (only user sees) | 'friends' (user + their friends see it)
    """
    if not user_id:
        return
    actor_name: Optional[str] = None
    actor_photo: Optional[str] = None
    actor_vip: Optional[str] = None
    if actor_id:
        try:
            actor = await db.users.find_one({"_id": ObjectId(actor_id)})
            if actor:
                actor_name = actor.get("displayName")
                actor_photo = actor.get("photoUrl")
                actor_vip = effective_vip_tier(actor)
        except Exception:
            pass

    await db.activities.insert_one({
        "userId": user_id,
        "actorId": actor_id,
        "actorName": actor_name,
        "actorPhoto": actor_photo,
        "actorVipTier": actor_vip,
        "type": activity_type,
        "message": message,
        "metadata": metadata or {},
        "audience": audience,
        "createdAt": datetime.utcnow(),
    })

# ==================== NOTIFICATIONS ====================

NOTIFICATION_MAX_AGE = timedelta(days=8)
NOTIFICATION_LIMIT = 80
NOTIFICATION_ORDER = [("createdAt", -1), ("_id", -1)]
ROOM_JOIN_NOTIFICATION = {
    "$or": [
        {"title": {"$regex": "^New Room Member$", "$options": "i"}},
        {"type": {"$in": ["user_joined", "room_join", "room_member_join"]}},
    ]
}


async def trim_notifications(user_id: str) -> None:
    # Delete by the overflow row's sort keys so concurrent inserts cannot
    # cause a newer notification to be removed by an earlier cleanup.
    overflow = await db.notifications.find(
        {"userId": user_id}, {"createdAt": 1}
    ).sort(NOTIFICATION_ORDER).skip(NOTIFICATION_LIMIT).limit(1).to_list(1)
    if overflow:
        oldest_extra = overflow[0]
        await db.notifications.delete_many({
            "userId": user_id,
            "$or": [
                {"createdAt": {"$lt": oldest_extra["createdAt"]}},
                {"createdAt": oldest_extra["createdAt"], "_id": {"$lte": oldest_extra["_id"]}},
            ],
        })


async def create_notification(notification: dict) -> None:
    await db.notifications.insert_one(notification)
    await trim_notifications(notification["userId"])
    await send_notification_event(notification["userId"])


async def create_notifications(notifications: list[dict]) -> None:
    await db.notifications.insert_many(notifications)
    for user_id in {notification["userId"] for notification in notifications}:
        await trim_notifications(user_id)
        await send_notification_event(user_id)


def active_notifications(user_id: str) -> dict:
    return {
        "userId": user_id,
        "createdAt": {"$gt": datetime.utcnow() - NOTIFICATION_MAX_AGE},
        "$nor": ROOM_JOIN_NOTIFICATION["$or"],
    }
