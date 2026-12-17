# Security Specification & Payload-First TDD (`Naturals Package Manager`)

## 1. Data Invariants
1. **Owner & Manager RBAC**: Only the verified salon owner (`vallapuneni6@gmail.com`) or a verified user whose email is registered in `/managers/{emailKey}` may read or write salon package, customer, and service visit records.
2. **Owner-Only Manager Management**: Only the verified salon owner may list, create, update, or delete `/managers/{managerId}` accounts or delete records during a full data reset.
3. **Strict Identity & No Self-Escalation**: Every created record must stamp `createdBy == request.auth.uid`, and no client may write arbitrary extra fields ("ghost fields") outside the declared schema.
4. **Path Variable Hardening**: Every document ID (`{packageId}`, `{customerId}`, `{managerId}`, `{soldPackageId}`, `{serviceId}`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. **No Unbounded Arrays & Atomic Subcollection Sync**: Service visits are stored in `/soldPackages/{soldPackageId}/services/{serviceId}`, and creating/updating a service visit validates parent `/soldPackages/{soldPackageId}` existence (`exists` / `existsAfter`).
6. **PII Protection**: Customer phone numbers and manager contact info are never exposed to unauthenticated or unregistered users.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: `GET /soldPackages/sold_1` with `auth = null` -> `PERMISSION_DENIED`.
2. **Unauthorized Google User Read**: `LIST /customers` with verified non-manager Google user `stranger@gmail.com` -> `PERMISSION_DENIED`.
3. **Unverified Email Spoof**: `CREATE /packages/pkg_1` with `email = 'vallapuneni6@gmail.com'`, `email_verified = false` -> `PERMISSION_DENIED`.
4. **Non-Owner Creating Manager**: `CREATE /managers/new_mgr` as a regular Manager (not Owner) -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: `CREATE /soldPackages/sold_99` with an extra `{ isAdmin: true }` field -> `PERMISSION_DENIED`.
6. **Identity Spoofing**: `CREATE /customers/9876543210` with `createdBy: 'other-uid'` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: `CREATE /customers/../../admin` or 500-char document ID -> `PERMISSION_DENIED`.
8. **Invalid Mobile Format**: `CREATE /customers/cust_bad` with `mobileNo: '123'` (not 10 digits) -> `PERMISSION_DENIED`.
9. **Oversized String Attack**: `CREATE /soldPackages/sold_big` with `customerName` > 120 chars -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: `UPDATE /soldPackages/sold_1` changing `createdBy` or `customerMobileNo` -> `PERMISSION_DENIED`.
11. **Disallowed Update Key**: `UPDATE /soldPackages/sold_1` modifying `packageValue` as a non-owner -> `PERMISSION_DENIED`.
12. **Orphaned Service Visit**: `CREATE /soldPackages/nonexistent_pkg/services/srv_1` without parent `soldPackage` existing -> `PERMISSION_DENIED`.
