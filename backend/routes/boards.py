from shared import (
    BoardCommentCreate,
    BoardPostCreate,
    Depends,
    HTTPException,
    ObjectId,
    Optional,
    api_router,
    create_notifications,
    create_room_activity,
    datetime,
    db,
    get_current_user,
)

# ==================== BOARD POSTS ====================

def _serialize_post(post: dict, current_user_id: str) -> dict:
    """Serialize a board post for API response"""
    likes = post.get("likes", [])
    return {
        "id": str(post["_id"]),
        "roomId": post["roomId"],
        "authorId": post["authorId"],
        "authorUsername": post.get("authorUsername", ""),
        "authorDisplayName": post.get("authorDisplayName", ""),
        "authorPhotoUrl": post.get("authorPhotoUrl"),
        "authorVipTier": post.get("authorVipTier"),
        "text": post["text"],
        "imageBase64": post.get("imageBase64"),
        "likesCount": len(likes),
        "commentsCount": post.get("commentsCount", 0),
        "likedByMe": current_user_id in likes,
        "createdAt": post["createdAt"].isoformat() if isinstance(post["createdAt"], datetime) else post["createdAt"]
    }

def _serialize_comment(comment: dict) -> dict:
    """Serialize a board comment for API response"""
    return {
        "id": str(comment["_id"]),
        "postId": comment["postId"],
        "authorId": comment["authorId"],
        "authorUsername": comment.get("authorUsername", ""),
        "authorDisplayName": comment.get("authorDisplayName", ""),
        "authorPhotoUrl": comment.get("authorPhotoUrl"),
        "authorVipTier": comment.get("authorVipTier"),
        "text": comment["text"],
        "createdAt": comment["createdAt"].isoformat() if isinstance(comment["createdAt"], datetime) else comment["createdAt"]
    }

@api_router.get("/users/{user_id}/posts")
async def get_user_posts(
    user_id: str,
    limit: int = 50,
    current_user: dict = Depends(get_current_user)
):
    """Get all posts authored by a specific user across rooms (Profile → Posts tab)."""
    me_id = str(current_user["_id"])
    posts = await db.board_posts.find({"authorId": user_id}).sort("createdAt", -1).limit(limit).to_list(limit)
    return [_serialize_post(post, me_id) for post in posts]


@api_router.get("/rooms/{room_id}/posts")
async def get_room_posts(
    room_id: str,
    limit: int = 50,
    before: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    """Get all posts for a specific room (Board feature)"""
    user_id = str(current_user["_id"])

    # Verify room exists
    room = await db.rooms.find_one({"_id": ObjectId(room_id)})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Build query
    query = {"roomId": room_id}
    if before:
        try:
            before_post = await db.board_posts.find_one({"_id": ObjectId(before)})
            if before_post:
                query["createdAt"] = {"$lt": before_post["createdAt"]}
        except Exception:
            pass

    # Fetch posts sorted by newest first
    posts = await db.board_posts.find(query).sort("createdAt", -1).limit(limit).to_list(limit)

    return [_serialize_post(post, user_id) for post in posts]

@api_router.post("/rooms/{room_id}/posts")
async def create_room_post(
    room_id: str,
    post_data: BoardPostCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create a new post in a room's Board"""
    user_id = str(current_user["_id"])

    # Verify room exists
    room = await db.rooms.find_one({"_id": ObjectId(room_id)})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Validate text content
    if not post_data.text or not post_data.text.strip():
        raise HTTPException(status_code=400, detail="Post text is required")

    if len(post_data.text) > 2000:
        raise HTTPException(status_code=400, detail="Post text cannot exceed 2000 characters")

    # Validate image size if provided (max 5MB base64)
    if post_data.imageBase64 and len(post_data.imageBase64) > 7_000_000:
        raise HTTPException(status_code=400, detail="Image too large (max 5MB)")

    # Create post
    post = {
        "roomId": room_id,
        "authorId": user_id,
        "authorUsername": current_user.get("username", ""),
        "authorDisplayName": current_user.get("displayName", ""),
        "authorPhotoUrl": current_user.get("photoUrl"),
        "authorVipTier": current_user.get("vipTier"),
        "text": post_data.text.strip(),
        "imageBase64": post_data.imageBase64,
        "likes": [],
        "commentsCount": 0,
        "createdAt": datetime.utcnow()
    }

    result = await db.board_posts.insert_one(post)
    post["_id"] = result.inserted_id

    # Log activity to room feed
    await create_room_activity(
        room_id=room_id,
        activity_type="post_created",
        actor_id=user_id,
        target_id=str(result.inserted_id),
        metadata={"postText": post_data.text.strip()[:100]}  # First 100 chars as preview
    )

    # Notify the author's accepted friends ("user created a new post")
    friend_links = await db.friends.find({
        "status": "accepted",
        "$or": [{"senderId": user_id}, {"receiverId": user_id}],
    }).to_list(500)
    friend_ids = {
        (f["receiverId"] if f["senderId"] == user_id else f["senderId"])
        for f in friend_links
    }
    if friend_ids:
        preview = post_data.text.strip()[:80] or ("Shared a photo" if post_data.imageBase64 else "New post")
        now = datetime.utcnow()
        notifications = [
            {
                "userId": fid,
                "title": f"{current_user['displayName']} posted",
                "body": preview,
                "type": "friend_post",
                "relatedUserId": user_id,
                "relatedPostId": str(result.inserted_id),
                "relatedRoomId": room_id,
                "createdAt": now,
                "readStatus": False,
            }
            for fid in friend_ids
        ]
        if notifications:
            await create_notifications(notifications)

    return _serialize_post(post, user_id)

@api_router.get("/posts/{post_id}")
async def get_post(post_id: str, current_user: dict = Depends(get_current_user)):
    """Get a single post by ID"""
    user_id = str(current_user["_id"])

    post = await db.board_posts.find_one({"_id": ObjectId(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    return _serialize_post(post, user_id)

@api_router.delete("/posts/{post_id}")
async def delete_post(post_id: str, current_user: dict = Depends(get_current_user)):
    """Delete a post (only by author)"""
    user_id = str(current_user["_id"])

    post = await db.board_posts.find_one({"_id": ObjectId(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    if post["authorId"] != user_id:
        raise HTTPException(status_code=403, detail="You can only delete your own posts")

    # Delete all comments for this post
    await db.board_comments.delete_many({"postId": post_id})

    # Delete the post
    await db.board_posts.delete_one({"_id": ObjectId(post_id)})

    return {"message": "Post deleted successfully"}

@api_router.post("/posts/{post_id}/like")
async def toggle_like_post(post_id: str, current_user: dict = Depends(get_current_user)):
    """Toggle like on a post"""
    user_id = str(current_user["_id"])

    post = await db.board_posts.find_one({"_id": ObjectId(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    likes = post.get("likes", [])
    if user_id in likes:
        # Unlike
        await db.board_posts.update_one(
            {"_id": ObjectId(post_id)},
            {"$pull": {"likes": user_id}}
        )
        liked = False
    else:
        # Like
        await db.board_posts.update_one(
            {"_id": ObjectId(post_id)},
            {"$addToSet": {"likes": user_id}}
        )
        liked = True

        # Log like activity to room feed (only for likes, not unlikes)
        await create_room_activity(
            room_id=post["roomId"],
            activity_type="post_liked",
            actor_id=user_id,
            target_id=post_id,
            target_name=post.get("authorUsername"),
            metadata={"postText": post.get("text", "")[:50]}
        )

    # Get updated post
    updated_post = await db.board_posts.find_one({"_id": ObjectId(post_id)})

    return {
        "liked": liked,
        "likesCount": len(updated_post.get("likes", []))
    }

@api_router.get("/posts/{post_id}/comments")
async def get_post_comments(
    post_id: str,
    limit: int = 50,
    current_user: dict = Depends(get_current_user)
):
    """Get all comments for a post"""
    post = await db.board_posts.find_one({"_id": ObjectId(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    comments = await db.board_comments.find({"postId": post_id}).sort("createdAt", 1).limit(limit).to_list(limit)

    return [_serialize_comment(comment) for comment in comments]

@api_router.post("/posts/{post_id}/comments")
async def create_comment(
    post_id: str,
    comment_data: BoardCommentCreate,
    current_user: dict = Depends(get_current_user)
):
    """Add a comment to a post"""
    user_id = str(current_user["_id"])

    post = await db.board_posts.find_one({"_id": ObjectId(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    if not comment_data.text or not comment_data.text.strip():
        raise HTTPException(status_code=400, detail="Comment text is required")

    if len(comment_data.text) > 500:
        raise HTTPException(status_code=400, detail="Comment cannot exceed 500 characters")

    comment = {
        "postId": post_id,
        "authorId": user_id,
        "authorUsername": current_user.get("username", ""),
        "authorDisplayName": current_user.get("displayName", ""),
        "authorPhotoUrl": current_user.get("photoUrl"),
        "authorVipTier": current_user.get("vipTier"),
        "text": comment_data.text.strip(),
        "createdAt": datetime.utcnow()
    }

    result = await db.board_comments.insert_one(comment)
    comment["_id"] = result.inserted_id

    # Increment comment count on post
    await db.board_posts.update_one(
        {"_id": ObjectId(post_id)},
        {"$inc": {"commentsCount": 1}}
    )

    return _serialize_comment(comment)

@api_router.delete("/comments/{comment_id}")
async def delete_comment(comment_id: str, current_user: dict = Depends(get_current_user)):
    """Delete a comment (only by author)"""
    user_id = str(current_user["_id"])

    comment = await db.board_comments.find_one({"_id": ObjectId(comment_id)})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")

    if comment["authorId"] != user_id:
        raise HTTPException(status_code=403, detail="You can only delete your own comments")

    # Delete the comment
    await db.board_comments.delete_one({"_id": ObjectId(comment_id)})

    # Decrement comment count on post
    await db.board_posts.update_one(
        {"_id": ObjectId(comment["postId"])},
        {"$inc": {"commentsCount": -1}}
    )

    return {"message": "Comment deleted successfully"}
