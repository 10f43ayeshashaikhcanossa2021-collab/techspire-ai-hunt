# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Tenant Isolation (`organisation_id`)**: Every workspace document (`campaigns`, `businesses`, `leads`, `research_jobs`, `research_evidence`, `ai_reports`, `pitch_drafts`, `message_drafts`, `activities`, `follow_ups`, `deals`, `proposals`, `duplicate_decisions`) MUST carry an `organisation_id` matching an active membership (`memberships/{orgId}_{uid}`) for `request.auth.uid`.
2. **PII Isolation (`users`)**: `users/{userId}` holds user email and can ONLY be read or written by `request.auth.uid == userId` with `email_verified == true`.
3. **Self-Assigned Privilege Prevention**: Users creating their own initial workspace can only create `role: 'owner'` on their personal bootstrap `organisations/org_{uid}` and `memberships/org_{uid}_{uid}` atomically, and cannot escalate role on existing memberships or join another user's organisation without existing membership.
4. **Immutable Ownership & Parent Keys**: Once created, `organisation_id`, `created_at`, `created_by`, `lead_id`, `campaign_id`, and `deal_id` cannot be reassigned on `update`.
5. **Temporal Integrity**: `created_at` on `create` and `updated_at` on `create`/`update` MUST equal `request.time`.
6. **Parent Existence**: Leads, research_jobs, and businesses must reference an existing `campaign` in the same `organisation_id`; research_evidence, ai_reports, pitch_drafts, follow_ups, and deals must reference an existing `lead` in the same `organisation_id`.
7. **Strict Key & Size Enforcement**: Every collection enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` bounds on every string and list.
8. **Terminal State Locking**: `research_jobs` in terminal state (`completed`, `failed`, `cancelled`) and `duplicate_decisions` with `decision == 'undone'` cannot be mutated further.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Cross-Tenant Read**: User B (`uidB`, `org_uidB`) attempts `get(/leads/lead_in_org_uidA)` -> `PERMISSION_DENIED`.
2. **Cross-Tenant List**: User B runs `list(/campaigns)` where `organisation_id == 'org_uidA'` -> `PERMISSION_DENIED`.
3. **Ghost Field / Shadow Create**: User A submits `campaigns` create with an extra `"isAdmin": true` key -> `PERMISSION_DENIED` (`hasOnly` rejects).
4. **Unverified Email Write**: User with `email_verified: false` attempts to create a campaign -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: User A creates `activities` with `actor_id: 'uidB'` -> `PERMISSION_DENIED`.
6. **Cross-Tenant Parent Forgery**: User A creates a `lead` with `organisation_id: 'org_uidA'` pointing to `campaign_id` belonging to `org_uidB` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User A writes to `/leads/<200-char-invalid-$id>` -> `PERMISSION_DENIED` (`isValidId` rejects).
8. **Privilege Escalation on Profile**: User A updates `profiles/{uidA}` trying to change `organisation_id` or `role` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: User A creates a campaign with `created_at: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
10. **Terminal State Mutation**: User A updates a `research_jobs` doc whose `status` is already `'completed'` -> `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: User A updates `leads/{id}` setting `notes` to a 20,000-character string -> `PERMISSION_DENIED` (`size() <= 5000`).
12. **PII Snooping**: User B attempts `get(/users/{uidA})` or `list(/users)` -> `PERMISSION_DENIED`.
