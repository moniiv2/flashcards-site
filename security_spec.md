# Security Specification & Payload-First TDD

## Data Invariants
1. **Identity Isolation**: A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the authenticated, email-verified user whose `request.auth.uid == userId`. Listing `/users` is strictly prohibited (`allow list: if false`).
2. **Immutable Ownership & Creation Metadata**: `uid`, `email`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
3. **Strict Schema Enforcement**: No unapproved/shadow fields (such as `isAdmin`, `role`, or arbitrary keys) may be written on create or update. All string lengths and ID formats are bounded.

## Dirty Dozen Attack Payloads (All Must Result in `PERMISSION_DENIED`)
1. **Unauthenticated read** of `/users/userA`.
2. **Cross-user PII read**: `userB` reads `/users/userA`.
3. **Collection list scraping**: Authenticated `userA` lists `/users`.
4. **Unverified email spoof**: `userA` with `email_verified: false` creates `/users/userA`.
5. **Identity spoofing on create**: `userB` creates `/users/userA` or sets `uid: "userA"` inside `/users/userB`.
6. **Shadow field injection on create**: `userA` creates `/users/userA` with extra field `isAdmin: true`.
7. **Client timestamp forgery on create**: `userA` creates `/users/userA` with backdated `createdAt`.
8. **ID poisoning**: Write to `/users/bad..id` or a >128 char document ID.
9. **String size overflow (Denial of Wallet)**: `displayName` > 120 chars or `photoURL` > 500 chars.
10. **Immutable field mutation on update**: `userA` updates `uid`, `email`, or `createdAt`.
11. **Shadow key on update**: `userA` updates `/users/userA` adding `role: "admin"`.
12. **Client timestamp forgery on update**: `userA` updates `onboardingCompleted: true` with a non-`request.time` `updatedAt`.
