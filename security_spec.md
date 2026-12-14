# TechSpire AI Sales Hunter — Phase 1 Security Specification

## 1. Data Invariants

1. **Ownership Isolation (PII Protection)**: A `/users/{userId}` document contains PII (`email`, `fullName`) and may only be read (`get`) or written (`create`, `update`) by the authenticated owner whose `request.auth.uid == userId`. Collection-wide `list` queries on `/users` are strictly denied.
2. **Verified Email Gate**: All Firestore writes on `/users/{userId}` require `request.auth.token.email_verified == true`.
3. **Identity & Immutable Fields**: `uid`, `email`, and `createdAt` cannot be spoofed at creation or altered during updates (`uid == userId == request.auth.uid`, `createdAt == request.time` on create).
4. **Strict Schema & Bounds**: Only `['uid', 'fullName', 'email', 'createdAt', 'updatedAt']` are allowed; `fullName` is bounded to `2..100` chars, `email` to `3..254` chars, and `uid` matches `^[a-zA-Z0-9_\-]+$` (`1..128` chars).
5. **Global Default Deny**: Any collection path not explicitly matched defaults to `allow read, write: if false;`.

## 2. Adversarial "Dirty Dozen" Payloads

1. **Unauthenticated Read**: `get /users/user_1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Cross-Tenant PII Read**: `get /users/user_2` signed in as `user_1` -> `PERMISSION_DENIED`.
3. **Collection Scrape (`list`)**: `list /users` signed in as `user_1` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: `create /users/user_1` with `email_verified: false` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: `create /users/user_2` signed in as `user_1` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: `create /users/user_1` including `{ isAdmin: true, role: 'superadmin' }` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery on Create**: `create /users/user_1` with `createdAt` set to past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: `create /users/bad$id..with..chars` -> `PERMISSION_DENIED`.
9. **Denial-of-Wallet Oversized String**: `update /users/user_1` with `fullName` of 5,000 characters -> `PERMISSION_DENIED`.
10. **Immutable Field Mutation**: `update /users/user_1` attempting to modify `uid`, `email`, or `createdAt` -> `PERMISSION_DENIED`.
11. **Missing `updatedAt` Server Timestamp**: `update /users/user_1` modifying `fullName` without `updatedAt == request.time` -> `PERMISSION_DENIED`.
12. **Unauthorized Delete**: `delete /users/user_1` -> `PERMISSION_DENIED`.
