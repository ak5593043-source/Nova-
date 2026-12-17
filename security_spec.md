# NOVA Cloud Sync — Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Zero Public / Cross-User Exposure (PII Isolation)**: Every `/users/{userId}` document contains PII (`email`, `displayName`, `photoURL`) and private preferences (`memories`, `chatLockPinHash`). Only `request.auth.uid == userId` may read or write their own profile. Blanket `isSignedIn()` reads and collection-wide `list` queries on `/users` are strictly forbidden.
2. **Master Gate Relational Integrity**: A `/users/{userId}/conversations/{conversationId}` document cannot be created or updated unless the parent `/users/{userId}` document exists (`exists(...)`) and `userId == request.auth.uid`.
3. **Strict Identity & Immutability**: `uid` (on `UserProfile`), `userId` and `id` (on `CloudConversation`), and `createdAt` are immutable after creation and must match `request.auth.uid` and the path variables.
4. **Verified Auth & Server Timestamps**: All writes require `request.auth != null && request.auth.token.email_verified == true`. `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
5. **Volumetric & Structural Guards**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string enforces explicit `maxLength`, `memories` is bounded to `<= 50` strings, `messages` is bounded to `<= 200` maps, and strict `hasOnly()` / `affectedKeys().hasOnly()` prevents shadow or ghost fields.
6. **Secure List Queries**: Listing `/users/{userId}/conversations`, `/users/{userId}/memories`, and `/users/{userId}/projects` enforces `isOwner(userId) && resource.data.userId == request.auth.uid` directly in the rule with zero `get()`/`exists()` calls inside `allow list`.
7. **Project Subcollection Isolation & Bounds**: Every `/users/{userId}/projects/{projectId}` document enforces parent user existence, verified owner-only writes, immutable `id`/`userId`/`createdAt`, strict `hasOnly`/`affectedKeys().hasOnly`, `tasks.size() <= 50`, `milestones.size() <= 25`, `name.size() <= 120`, and `notes.size() <= 12000`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Adversarial Payload / Operation | Expected Result |
|---|---------------|-------------|----------------------------------|-----------------|
| 1 | Unauthenticated Read | `/users/alice` | `get` with `auth: null` | `PERMISSION_DENIED` |
| 2 | Cross-User PII Theft | `/users/alice` | `get` by `bob` (`uid: "bob"`) | `PERMISSION_DENIED` |
| 3 | Users Collection Enumeration | `/users` | `list` by authenticated user `bob` | `PERMISSION_DENIED` |
| 4 | Unverified Email Write | `/users/alice` | `create` with `email_verified: false` | `PERMISSION_DENIED` |
| 5 | Identity Spoofing | `/users/alice` | `create` by `bob` with `{ uid: "alice", ... }` | `PERMISSION_DENIED` |
| 6 | Shadow / Ghost Field Injection | `/users/alice` | `create` or `update` adding `{ isAdmin: true }` | `PERMISSION_DENIED` |
| 7 | Forged Timestamp | `/users/alice` | `create` with client `createdAt` != `request.time` | `PERMISSION_DENIED` |
| 8 | Immutable Field Tampering | `/users/alice/conversations/c1` | `update` modifying `userId` or `createdAt` | `PERMISSION_DENIED` |
| 9 | Orphaned Subcollection Write | `/users/alice/conversations/c1` | `create` when parent `/users/alice` does not exist | `PERMISSION_DENIED` |
| 10 | Path ID Poisoning | `/users/alice/conversations/bad$id..` | `create` with invalid characters or >128 char ID | `PERMISSION_DENIED` |
| 11 | Volumetric / Array Exhaustion | `/users/alice/conversations/c1` | `create` with `messages.length == 201` or `title.length > 160` | `PERMISSION_DENIED` |
| 12 | Cross-User Conversation List | `/users/alice/conversations` | `list` by `bob` | `PERMISSION_DENIED` |
| 13 | Cross-User Project Access | `/users/alice/projects/p1` | `get`/`list`/`create` by `bob` | `PERMISSION_DENIED` |
| 14 | Project Volumetric Exhaustion | `/users/alice/projects/p1` | `create` with `tasks.length == 51` or `milestones.length == 26` | `PERMISSION_DENIED` |
