# Security Specification & Payload-First TDD (`vega-49493`)

## 1. Data Invariants

1. **Identity Integrity**: Every user-owned document (`/users/{userId}`, `/public_profiles/{userId}`) MUST enforce `data.id == request.auth.uid` on client creation and immutability of `id` on updates.
2. **Email Verification Gate**: Standard write operations MUST enforce `request.auth.token.email_verified == true`.
3. **Privilege Escalation Prevention**: Non-admin users cannot set `role`, `vipLevel > 0`, `coins != 5000`, `diamonds != 0`, `isBanned == true`, or `isMuted == true` when creating `/users/{userId}`. Only verified admins (`exists(/databases/$(database)/documents/admins/$(request.auth.uid))` or email-verified bootstrapped admins) can mutate RBAC/admin fields or modify `/admins/{adminId}`, `/gifts/{giftId}`, `/store_items/{itemId}`, `/room_backgrounds/{bgId}`, or `/agents/{agentId}`.
4. **PII Isolation**: Private user PII (`email`, private wallet fields) resides exclusively in `/users/{userId}` with `get` restricted to owner or admin and `list` restricted to `resource.data.id == request.auth.uid || isBootstrappedAdmin()`. Public room badges/avatars reside in `/public_profiles/{userId}` with zero PII fields.
5. **Master Gate Relational Integrity**: Subcollections `/users/{userId}/inventory/{itemId}`, `/rooms/{roomId}/messages/{messageId}`, and `/rooms/{roomId}/live_events/{eventId}` MUST verify the parent document exists via `exists()`/`get()` and reject writes from users present in the parent room's `bannedUserIds`.
6. **Path Variable & Payload Size Hardening**: Every document ID path variable MUST satisfy `isValidId(id)` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) on single-document operations (`get`, `create`, `update`, `delete`). Every string and list field MUST have explicit `.size()` boundaries.
7. **Action-Based Updates & Terminal State Locking**: Updates MUST use `isValid[Entity](incoming())` and `incoming().diff(existing()).affectedKeys().hasOnly([...])`. Completed/rejected `/transactions/{txId}` records are immutable (`existing().status == 'pending'` required for admin status update, `delete: false`).
8. **Secure List Queries**: Every `allow list` rule MUST evaluate `resource.data` directly without `get()` or `exists()` lookups.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Context | Expected Result |
|---|---------------|-------------|-----------------------------|-----------------|
| 1 | **Identity Spoofing on Signup** | `/users/victim_uid` | Authenticated as `attacker_uid`, tries `create` `/users/victim_uid` with `{ id: "victim_uid", ... }` | `PERMISSION_DENIED` |
| 2 | **Self-Assigned Admin / Unlimited Coins** | `/users/attacker_uid` | Authenticated non-admin tries `create` with `{ role: "admin", vipLevel: 15, coins: 999999999 }` | `PERMISSION_DENIED` |
| 3 | **Shadow / Ghost Field Injection** | `/users/attacker_uid` | Owner tries `update` adding `{ displayName: "Hack", isVerifiedAdmin: true }` | `PERMISSION_DENIED` |
| 4 | **Email Spoofing (Unverified Email)** | `/gifts/gift_hack` | Auth token `email: "dbehswvxdsbsn@gmail.com"`, `email_verified: false` tries `create` | `PERMISSION_DENIED` |
| 5 | **PII Blanket Read / Scraping** | `/users/other_uid` | Non-admin authenticated user tries `get('/users/other_uid')` or unscoped `list('/users')` | `PERMISSION_DENIED` |
| 6 | **ID Poisoning (Resource Exhaustion)** | `/rooms/<2000-char-id>` | Authenticated user tries `create` with oversized or invalid characters (`../admin`) in document ID | `PERMISSION_DENIED` |
| 7 | **Orphaned Subcollection Write** | `/rooms/nonexistent_room/messages/msg_1` | Tries `create` room message for a room ID that does not exist in `/rooms` | `PERMISSION_DENIED` |
| 8 | **Banned User Bypass in Room** | `/rooms/room_1/messages/msg_2` | User UID is in `/rooms/room_1.bannedUserIds` and tries `create` message or `update` seats | `PERMISSION_DENIED` |
| 9 | **Room Ownership Hijack** | `/rooms/room_1` | Non-owner participant tries `update` modifying `ownerId` or `password` | `PERMISSION_DENIED` |
| 10 | **Value Poisoning on Whitelisted Key** | `/rooms/room_1` | Non-banned user updates `seats` with an oversized list (`seats.size() > 24`) or non-list type `"hacked"` | `PERMISSION_DENIED` |
| 11 | **Transaction Terminal State Tampering** | `/transactions/tx_completed` | User or admin tries to mutate a `status: 'completed'` transaction or `delete` it | `PERMISSION_DENIED` |
| 12 | **Catalog Poisoning by Regular User** | `/store_items/free_vip` | Non-admin tries `create` or `update` on `/store_items/{itemId}` or `/gifts/{giftId}` | `PERMISSION_DENIED` |
