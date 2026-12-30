from shared import (
    Depends,
    HTTPException,
    NOTIFICATION_LIMIT,
    NOTIFICATION_ORDER,
    ObjectId,
    active_notifications,
    api_router,
    db,
    get_current_user,
    send_notification_event,
)



@api_router.get("/notifications")
async def get_notifications(current_user: dict = Depends(get_current_user), limit: int = NOTIFICATION_LIMIT):
    """Get the newest retained notifications."""
    user_id = str(current_user["_id"])

    limit = max(1, min(limit, NOTIFICATION_LIMIT))
    notifications = await db.notifications.find(
        active_notifications(user_id)
    ).sort(NOTIFICATION_ORDER).limit(limit).to_list(limit)

    return [
        {
            "id": str(notif["_id"]),
            "title": notif["title"],
            "body": notif["body"],
            "type": notif.get("type", "general"),
            "readStatus": notif.get("readStatus", False),
            "createdAt": notif["createdAt"]
        } for notif in notifications
    ]

@api_router.get("/notifications/unread-count")
async def get_unread_count(current_user: dict = Depends(get_current_user)):
    """Get count of unread notifications"""
    user_id = str(current_user["_id"])
    notifications = await db.notifications.find(
        active_notifications(user_id), {"readStatus": 1}
    ).sort(NOTIFICATION_ORDER).limit(NOTIFICATION_LIMIT).to_list(NOTIFICATION_LIMIT)
    return {"count": sum(not notification.get("readStatus", False) for notification in notifications)}

@api_router.post("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, current_user: dict = Depends(get_current_user)):
    """Mark a single notification as read"""
    user_id = str(current_user["_id"])

    result = await db.notifications.update_one(
        {"_id": ObjectId(notification_id), "userId": user_id},
        {"$set": {"readStatus": True}}
    )

    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")

    return {"message": "Notification marked as read"}

@api_router.post("/notifications/read-all")
async def mark_all_read(current_user: dict = Depends(get_current_user)):
    """Mark all notifications as read"""
    user_id = str(current_user["_id"])

    await db.notifications.update_many(
        {"userId": user_id, "readStatus": False},
        {"$set": {"readStatus": True}}
    )

    await send_notification_event(user_id)
    return {"message": "All notifications marked as read"}

@api_router.delete("/notifications/{notification_id}")
async def delete_notification(notification_id: str, current_user: dict = Depends(get_current_user)):
    """Delete a notification"""
    user_id = str(current_user["_id"])

    result = await db.notifications.delete_one({
        "_id": ObjectId(notification_id),
        "userId": user_id
    })

    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")

    return {"message": "Notification deleted"}
