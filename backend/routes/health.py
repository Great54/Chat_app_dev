from shared import (
    HTTPException,
    api_router,
    asyncio,
    db,
    os,
    SECRET_KEY,
)

@api_router.get("/health")
async def service_health():
    try:
        await asyncio.wait_for(db.command("ping"), timeout=3)
    except Exception as error:
        raise HTTPException(status_code=503, detail="Database unavailable") from error
    mail = {"keyPresent": bool(os.getenv("RESEND_API_KEY", "").strip()),
            "senderSet": bool(os.getenv("SENDER_EMAIL", "").strip())}
    recovery_ready = all(mail.values()) and bool(SECRET_KEY.strip()) and SECRET_KEY != "your-secret-key-change-in-production"
    return {"status": "ok" if recovery_ready else "degraded",
            "revision": os.getenv("RENDER_GIT_COMMIT", "")[:12],
            "mail": mail, "arena": {"workers": 1, "maxWorkers": 1}}
