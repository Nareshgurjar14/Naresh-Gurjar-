# MESS MANAGER Security Specification (Payload-First TDD)

## 1. Data Invariants
1. A Manager must be a Google-verified authenticated user (`request.auth.token.email_verified == true`) to create or own a branch.
2. No user can self-assign `manager` role onto another user's branch; a Consumer or Seller's `users/{uid}` document can only be linked to a branch if created by that branch's Manager OR matched to a Manager-created `emailInvites/{emailLower}` document with a verified email.
3. Every subcollection document (`accounts`, `media`, `transactions`, `dietEntries`, `dietPrices`, `transfers`) must satisfy `branchId == pathBranchId` and require an existing parent branch document.
4. No `password`, `plainPassword`, or secret field is ever allowed inside any Firestore document (`hasOnly` strictly blocks unknown fields).
5. Transfer requests start strictly in `status == 'pending'`. Only the Branch Manager can transition a `pending` transfer to `approved` or `rejected`. Terminal states (`approved`, `rejected`) cannot be re-approved or modified (preventing duplicate approvals).
6. Only Branch Manager or the matching Consumer account holder (for their own `accountId` only) can add a meal `dietEntry`. Only the Branch Manager can delete/override ledger records or modify diet prices.
7. All numeric financial fields must be finite numbers within safe bounds (`amount > 0 && amount <= 10000000`).
8. All timestamps (`createdAt`, `updatedAt`) are strictly checked against `request.time`.

## 2. Dirty Dozen Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Shadow Role Escalation**: Consumer creates `/users/{uid}` with `role: "manager"` on a branch they do not own.
2. **Ghost Password Field**: Manager creates `/branches/{b}/accounts/{a}` with an extra `password: "123456"` key.
3. **Spoofed Admin Email**: Attacker with `email: "gurjarnarendra159@gmail.com"` and `email_verified: false` tries to read/write `/branches/{b}`.
4. **Cross-Branch Injection**: Manager of Branch A creates a transaction in `/branches/branchB/transactions/{tx}` with `branchId: "branchA"`.
5. **Direct Transfer Approval by Consumer**: Consumer updates `/branches/{b}/transfers/{t}` changing `status: "pending"` to `"approved"`.
6. **Duplicate Approval Replay**: Manager updates an already `"approved"` transfer back to `"pending"` or `"approved"` again.
7. **ID Poisoning**: Creating `/branches/{1500-char-junk}` exceeds `isValidId()` 128-char regex guard.
8. **Negative Transfer Amount**: Consumer submits transfer with `amount: -5000`.
9. **Other Consumer Diet Entry**: Consumer A writes a `/branches/{b}/dietEntries/{d}` for Consumer B's `accountId`.
10. **PII Blanket Read**: Unauthenticated or unrelated user runs `list` on `/branches/{b}/accounts` or `/emailInvites`.
11. **Fake Timestamp**: Creating a transaction with `createdAt` set to a client-forged past timestamp instead of `request.time`.
12. **Unbounded Media Payload**: Uploading a `dataUrl` exceeding `140000` characters to `/branches/{b}/media/{m}`.
