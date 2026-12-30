from shared import (
    BaseModel,
    Depends,
    DuplicateKeyError,
    Field,
    ForgotPasswordRequest,
    HTTPException,
    MAIL_CONFIGURED,
    SENDER_EMAIL,
    ResetPasswordRequest,
    SECRET_KEY,
    Token,
    USERNAME_COLLATION,
    UserLogin,
    UserProfile,
    UserRegister,
    _build_user_profile,
    add_coins,
    api_router,
    asyncio,
    create_access_token,
    datetime,
    db,
    get_current_user,
    get_password_hash,
    hashlib,
    hmac,
    logger,
    maybe_grant_vip_pro_monthly,
    pick_random_default_avatar,
    secrets,
    send_reset_otp_email,
    timedelta,
    verify_password,
)

# ==================== AUTH ROUTES ====================

class Registration(Token):
    profile: UserProfile


@api_router.post("/auth/register", response_model=Registration)
async def register(user_data: UserRegister):
    email = user_data.email.lower()
    username = user_data.username.strip().lower()
    if not username:
        raise HTTPException(status_code=422, detail="Username is required.")

    # Create user
    hashed_password = await asyncio.to_thread(get_password_hash, user_data.password)
    now = datetime.utcnow()
    # BSON dates retain milliseconds. Return the same timestamps as /auth/me.
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    user_doc = {
        "email": email,
        "password": hashed_password,
        "username": username,
        "displayName": user_data.displayName,
        "photoUrl": pick_random_default_avatar(),
        "bio": "",
        "coins": 100,  # Starting bonus
        "xp": 0,
        "level": 0,
        "achievements": [],
        "currentRoomId": None,
        "onlineStatus": True,
        "lastSeen": now,
        "createdAt": now
    }

    try:
        result = await db.users.insert_one(user_doc)
    except DuplicateKeyError as error:
        raise HTTPException(status_code=400, detail="Username already registered.") from error

    # Create token
    access_token = create_access_token({"sub": str(result.inserted_id)})

    return Registration(access_token=access_token, token_type="bearer", profile=_build_user_profile(user_doc))

@api_router.post("/auth/login", response_model=Token)
async def login(user_data: UserLogin):
    identifier = user_data.identifier.strip()
    user = await db.users.find_one({"username": identifier.lower()}, collation=USERNAME_COLLATION)
    if not user:
        matches = await db.users.find({"email": identifier.lower()}).limit(2).to_list(length=2)
        if len(matches) > 1:
            raise HTTPException(status_code=401, detail="This email is shared by multiple accounts. Sign in with your username.")
        user = next(iter(matches), None)

    if not user:
        raise HTTPException(status_code=401, detail="No account found with this email/username. Please sign up first.")

    if not await asyncio.to_thread(verify_password, user_data.password, user["password"]):
        raise HTTPException(status_code=401, detail="Incorrect password. Please try again.")

    # Update online status
    await db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"onlineStatus": True, "lastSeen": datetime.utcnow()}}
    )

    # Add daily login reward
    last_login = user.get("lastSeen")
    if last_login:
        if (datetime.utcnow() - last_login).days >= 1:
            await add_coins(str(user["_id"]), 50, "daily_login", "Daily login reward")

    # VIP Pro monthly bonus (2000 coins, every 30 days)
    try:
        await maybe_grant_vip_pro_monthly(user)
    except Exception as e:
        logger.error(f"Failed to grant VIP Pro monthly: {e}")

    access_token = create_access_token({"sub": str(user["_id"])})
    return {"access_token": access_token, "token_type": "bearer"}

async def find_recovery_account(email: str | None, username: str | None):
    name = (username or "").strip().lower()
    if not name and not email:
        raise HTTPException(422, "Enter your username or account email.")
    query = {}
    if email:
        query["email"] = email.strip().lower()
    if name:
        query["username"] = name
    # Multiple accounts can share a mailbox. Never guess which one to reset.
    matches = await db.users.find(query).limit(2).to_list(length=2)
    return matches[0] if len(matches) == 1 else None


def password_reset_digest(account_id: str, code: str) -> str:
    return hmac.new(SECRET_KEY.encode(), f"reset:{account_id}:{code}".encode(), hashlib.sha256).hexdigest()


@api_router.post("/auth/forgot-password")
async def forgot_password(request: ForgotPasswordRequest):
    if not MAIL_CONFIGURED or not SENDER_EMAIL or not SECRET_KEY.strip() or SECRET_KEY == "your-secret-key-change-in-production":
        raise HTTPException(status_code=503, detail="Password recovery email is currently unavailable.")

    reply = {"message": "If the account exists, a reset code has been sent."}
    account = await find_recovery_account(request.email, request.username)
    if not account:
        return reply

    account_id = str(account["_id"])
    now = datetime.utcnow()
    code = f"{secrets.randbelow(1_000_000):06d}"
    digest = password_reset_digest(account_id, code)
    try:
        await db.password_reset_tokens.update_one(
            {"_id": account_id, "createdAt": {"$lte": now - timedelta(minutes=1)}},
            {"$set": {
                "digest": digest,
                "expiry": now + timedelta(minutes=15),
                "attempts": 0,
                "used": False,
                "createdAt": now,
            }},
            upsert=True,
        )
    except DuplicateKeyError:
        return reply

    if not await send_reset_otp_email(account["email"], code):
        await db.password_reset_tokens.delete_one({"_id": account_id, "digest": digest})
    return reply


@api_router.post("/auth/reset-password")
async def reset_password(request: ResetPasswordRequest):
    code = request.token.strip()
    new_password = request.new_password
    if len(new_password) < 6 or len(new_password.encode()) > 72:
        raise HTTPException(status_code=400, detail="Use at least 6 characters and at most 72 bytes.")

    account = await find_recovery_account(request.email, request.username)
    if not account:
        raise HTTPException(status_code=400, detail="Invalid or expired reset code. Request a new code if needed.")
    account_id = str(account["_id"])
    eligible = {"_id": account_id, "expiry": {"$gt": datetime.utcnow()}, "attempts": {"$lt": 5}, "used": False}
    if len(code) == 6 and code.isascii() and code.isdecimal():
        record = await db.password_reset_tokens.find_one_and_update(
            {**eligible, "digest": password_reset_digest(account_id, code)},
            {"$set": {"used": True}},
        )
        if record:
            await db.users.update_one(
                {"_id": account["_id"]},
                {"$set": {"password": get_password_hash(new_password)}},
            )
            return {"message": "Password updated. Sign in with your new password."}

    await db.password_reset_tokens.update_one(eligible, {"$inc": {"attempts": 1}})
    raise HTTPException(status_code=400, detail="Invalid or expired reset code. Request a new code if needed.")


class DeletionRequest(BaseModel):
    password: str = Field(min_length=1, max_length=256)


@api_router.post("/auth/deletion-request", status_code=202)
async def request_deletion(payload: DeletionRequest, current_user: dict = Depends(get_current_user)):
    # Use the authenticated ID because multiple accounts can share an email.
    if not await asyncio.to_thread(verify_password, payload.password, current_user["password"]):
        raise HTTPException(status_code=403, detail="Check your current password.")
    await db.account_deletion_requests.update_one(
        {"_id": str(current_user["_id"])},
        {"$setOnInsert": {"requestedAt": datetime.utcnow(), "status": "pending"}},
        upsert=True,
    )
    return {"status": "received"}


@api_router.get("/auth/me", response_model=UserProfile)
async def get_me(current_user: dict = Depends(get_current_user)):
    return _build_user_profile(current_user)
