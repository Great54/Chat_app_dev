"""Razorpay-hosted VIP subscriptions. Only verified paid cycles grant access."""

from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from urllib.parse import urlparse

import httpx
from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel
from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from server import api_router, db, get_current_user

PLANS = {
    "pro_monthly": ("pro", 1, 19900),
    "elite_monthly": ("elite", 1, 29900),
    "pro_six_months": ("pro", 6, 69900),
    "elite_six_months": ("elite", 6, 89900),
}
TERMINAL = {"cancelled", "completed", "expired"}


class CheckoutRequest(BaseModel):
    packageId: str


def credentials():
    key = os.getenv("RAZORPAY_KEY_ID")
    secret = os.getenv("RAZORPAY_KEY_SECRET")
    webhook = os.getenv("RAZORPAY_WEBHOOK_SECRET")
    jwt_secret = os.getenv("SECRET_KEY", "")
    if not (key and secret and webhook and len(jwt_secret) >= 32):
        raise HTTPException(503, "VIP checkout is not configured")
    return key, secret, webhook


async def razorpay(method, path, *, data=None):
    key, secret, _ = credentials()
    try:
        async with httpx.AsyncClient(base_url="https://api.razorpay.com/v1/", auth=(key, secret), timeout=15) as client:
            response = await client.request(method, path, json=data)
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Razorpay could not complete the request. Try again later.") from None


def valid_checkout_url(url):
    parsed = urlparse(url or "")
    return parsed.scheme == "https" and parsed.hostname in {"rzp.io", "razorpay.com", "checkout.razorpay.com"}


@api_router.get("/payments/razorpay/vip/packages")
async def list_packages():
    return [
        {"id": package, "tier": tier, "months": months, "amount": amount, "currency": "INR"}
        for package, (tier, months, amount) in PLANS.items()
    ]


@api_router.post("/payments/razorpay/vip/checkout")
async def checkout(body: CheckoutRequest, user=Depends(get_current_user)):
    credentials()
    if body.packageId not in PLANS:
        raise HTTPException(422, "Unknown VIP plan")
    tier, months, amount = PLANS[body.packageId]
    plan_id = os.getenv(f"RAZORPAY_PLAN_{body.packageId.upper()}")
    if not plan_id or not plan_id.startswith("plan_"):
        raise HTTPException(503, "This VIP plan is not configured")

    user_id = user["_id"]
    subscriptions = db.razorpay_vip_subscriptions
    current = await subscriptions.find_one({"_id": user_id})
    if current:
        subscription_id = current.get("subscriptionId")
        if not subscription_id:
            raise HTTPException(409, "A checkout is already being prepared. Try again shortly.")
        remote = await razorpay("GET", f"subscriptions/{subscription_id}")
        if remote.get("status") not in TERMINAL:
            if (remote.get("status") == "created" and current["packageId"] == body.packageId
                    and valid_checkout_url(remote.get("short_url"))):
                return {"url": remote["short_url"]}
            raise HTTPException(409, "You already have a pending or active VIP subscription.")

    plan = await razorpay("GET", f"plans/{plan_id}")
    item = plan.get("item", {})
    if (plan.get("period"), plan.get("interval"), item.get("amount"), item.get("currency")) != ("monthly", months, amount, "INR"):
        raise HTTPException(503, "The Razorpay plan does not match the published price or billing period.")

    lock = {"_id": user_id, "packageId": body.packageId, "planId": plan_id, "tier": tier, "amount": amount}
    if current:
        result = await subscriptions.replace_one({"_id": user_id, "subscriptionId": current["subscriptionId"]}, lock)
        if not result.modified_count:
            raise HTTPException(409, "A checkout is already being prepared.")
    else:
        try:
            await subscriptions.insert_one(lock)
        except DuplicateKeyError:
            raise HTTPException(409, "A checkout is already being prepared.") from None

    try:
        remote = await razorpay("POST", "subscriptions", data={
            "plan_id": plan_id, "total_count": 12 // months, "quantity": 1,
            "customer_notify": True,
            "expire_by": int(datetime.now(timezone.utc).timestamp()) + 1800,
            "notes": {"genc_user_id": user_id},
        })
        subscription_id = remote.get("id")
        if not subscription_id or not valid_checkout_url(remote.get("short_url")):
            raise HTTPException(502, "Razorpay did not return a checkout link.")
        await db.razorpay_vip_checkout_index.insert_one({
            "_id": subscription_id, "userId": user_id, "tier": tier,
            "amount": amount, "planId": plan_id,
        })
        await subscriptions.update_one({"_id": user_id}, {"$set": {"subscriptionId": subscription_id}})
    except HTTPException:
        if current:
            await subscriptions.replace_one({"_id": user_id, "subscriptionId": {"$exists": False}}, current)
        else:
            await subscriptions.delete_one({"_id": user_id, "subscriptionId": {"$exists": False}})
        raise
    return {"url": remote["short_url"]}


@api_router.get("/payments/razorpay/vip/status")
async def status(user=Depends(get_current_user)):
    current = await db.razorpay_vip_subscriptions.find_one({"_id": user["_id"]})
    now = datetime.now(timezone.utc).timestamp()
    paid = user.get("razorpayPaidThrough") or {}
    paid_tier = next((tier for tier in ("elite", "pro") if paid.get(tier, 0) > now), None)
    return {
        "vipTier": user.get("vipTier"),
        "paidTier": paid_tier,
        "paidThrough": paid.get(paid_tier),
        "packageId": current.get("packageId") if current else None,
    }


@api_router.post("/payments/razorpay/vip/cancel")
async def cancel(user=Depends(get_current_user)):
    current = await db.razorpay_vip_subscriptions.find_one({"_id": user["_id"]})
    if not current or not current.get("subscriptionId"):
        raise HTTPException(404, "No VIP subscription")
    path = f"subscriptions/{current['subscriptionId']}"
    remote = await razorpay("GET", path)
    if remote.get("status") not in TERMINAL and not current.get("renewalCancelled"):
        await razorpay("POST", f"{path}/cancel", data={"cancel_at_cycle_end": remote.get("status") not in {"created", "authenticated"}})
        await db.razorpay_vip_subscriptions.update_one(
            {"_id": user["_id"], "subscriptionId": current["subscriptionId"]},
            {"$set": {"renewalCancelled": True}},
        )
    return {"message": "Renewal cancelled. Any paid access continues through the paid period."}


@api_router.post("/webhook/razorpay")
async def webhook(request: Request):
    _, _, secret = credentials()
    body = await request.body()
    digest = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    supplied = request.headers.get("X-Razorpay-Signature", "").encode()
    if not hmac.compare_digest(digest.encode(), supplied):
        raise HTTPException(401, "Invalid webhook signature")
    try:
        event = json.loads(body)
    except ValueError:
        raise HTTPException(400, "Invalid webhook payload") from None
    if event.get("event") != "subscription.charged":
        return {"ok": True}

    payload = event.get("payload", {})
    subscription = payload.get("subscription", {}).get("entity", {})
    payment = payload.get("payment", {}).get("entity", {})
    subscription_id = subscription.get("id")
    if not subscription_id:
        raise HTTPException(400, "Missing subscription")
    record = await db.razorpay_vip_checkout_index.find_one({"_id": subscription_id})
    if not record:
        return {"ok": True}
    paid_through = subscription.get("current_end")
    if (subscription.get("plan_id") != record["planId"] or not isinstance(paid_through, int)
            or payment.get("status") != "captured" or payment.get("currency") != "INR"
            or payment.get("amount") != record["amount"] or not payment.get("id")
            or payment.get("amount_refunded", 0) != 0):
        raise HTTPException(400, "Charge does not match the VIP subscription")
    # Later billing periods supersede earlier ones. Concurrent or repeated events
    # cannot lengthen an already recorded period.
    await db.users.update_one(
        {"_id": ObjectId(record["userId"])},
        {"$max": {f"razorpayPaidThrough.{record['tier']}": paid_through}},
    )
    return {"ok": True}
