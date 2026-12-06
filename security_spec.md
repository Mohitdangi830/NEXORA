# NEXORA Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains user email and settings and is strictly readable and writable only by `userId == request.auth.uid` (or bootstrapped global admin).
2. **Master Gate RBAC**: Every subcollection under `/workspaces/{workspaceId}/...` derives access synchronously from `/workspaces/{workspaceId}/members/{request.auth.uid}`. Removing a member document immediately revokes all reads and writes.
3. **Role Hierarchy**:
   - `viewer`: read-only access to workspace records; can mark own notifications read and comment if promoted.
   - `editor`: create/update projects, tasks, ideas, events, files, opportunities, meeting notes, comments, reminders, achievements, AI conversations.
   - `admin` / `owner`: manage members, invitations, workspace settings, integrations, automation rules, and delete records.
4. **Immutable Ownership & Timestamps**: `workspaceId`, `createdBy`, `ownerId`, and `createdAt` cannot be forged on create (`createdBy == request.auth.uid`, `createdAt == request.time`) or altered on update (`updatedAt == request.time`).
5. **Bounded Payloads**: Every string enforces a `.size()` ceiling matching `firebase-blueprint.json`; every array enforces a `.size() <= MAX` cap.
6. **Verified Identity**: All writes require `request.auth.token.email_verified == true`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Identity Spoofing on Project Create**: `{ workspaceId: "ws1", ownerId: "other-uid", createdBy: "other-uid", ... }` -> DENIED (`createdBy != request.auth.uid`).
2. **Shadow Field Injection on Task Update**: `{ status: "Done", isAdmin: true, updatedAt: serverTimestamp() }` -> DENIED (`affectedKeys().hasOnly(...)` rejects `isAdmin`).
3. **PII Blanket Read**: User B attempts `get(/users/userA)` -> DENIED (`isOwner(userId)` fails).
4. **Role Self-Escalation**: Viewer updates `/workspaces/ws1/members/viewerUid` with `{ role: "owner" }` -> DENIED (only owner/admin can change roles).
5. **Unverified Email Spoofing**: Token with `email: "mohitdangi151@gmail.com"`, `email_verified: false` -> DENIED (`isVerified()` fails).
6. **Orphaned Cross-Workspace Injection**: Creating a task in `/workspaces/ws1/tasks/t1` with `workspaceId: "ws2"` -> DENIED (`incoming().workspaceId == workspaceId`).
7. **ID Poisoning**: Creating `/workspaces/ws1/projects/invalid$id!with/junk` -> DENIED (`isValidId(projectId)` regex fails).
8. **Payload Bloat (Denial of Wallet)**: Project `description` with 50,000 chars -> DENIED (`size() <= 2000`).
9. **Unbounded Array Attack**: Idea `tags` array with 100 items -> DENIED (`size() <= 10`).
10. **Timestamp Backdating**: Creating a project with client-supplied `createdAt: "2020-01-01"` -> DENIED (`createdAt == request.time`).
11. **Terminal State Violation**: Updating an `Archived` project or `accepted` invitation without admin override -> DENIED.
12. **Cross-Tenant List Scraping**: Non-member querying `/workspaces/ws1/projects` -> DENIED (`isWorkspaceMember(workspaceId)` fails).
