/**
 * Phase 0 Security Specification Verification Suite (Dirty Dozen Cases)
 * Documents expected PERMISSION_DENIED outcomes for adversarial Firestore payloads.
 */
export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on soldPackages',
    operation: 'get',
    path: '/soldPackages/sold_1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unregistered signed-in user listing customers PII',
    operation: 'list',
    path: '/customers',
    auth: { uid: 'stranger-1', email: 'stranger@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified owner email spoofing',
    operation: 'create',
    path: '/packages/pkg_1',
    auth: { uid: 'spoof-1', email: 'vallapuneni6@gmail.com', email_verified: false },
    payload: {
      id: 'pkg_1',
      code: 'Pay 5000 Get 6500',
      packageValue: 5000,
      serviceValue: 6500,
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'spoof-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Non-owner manager attempting to add a manager',
    operation: 'create',
    path: '/managers/test_mgr_gmail_com',
    auth: { uid: 'mgr-1', email: 'mgr1@gmail.com', email_verified: true },
    payload: {
      id: 'test_mgr_gmail_com',
      name: 'Rogue Manager',
      mobileNo: '9876543210',
      email: 'rogue@gmail.com',
      passcodeHash: 'hash',
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'mgr-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow ghost field injection on soldPackage create',
    operation: 'create',
    path: '/soldPackages/sold_99',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    payload: {
      id: 'sold_99',
      receiptNo: 'SLN-1001',
      customerId: '9876543210',
      customerMobileNo: '9876543210',
      customerName: 'Test',
      packageId: 'pkg_1',
      packageValue: 5000,
      serviceValue: 6500,
      servicesUsedTotal: 0,
      servicesCount: 0,
      assignedAt: '2026-12-17T12:00:00.000Z',
      createdBy: 'owner-1',
      ghostAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Identity spoofing createdBy mismatch',
    operation: 'create',
    path: '/customers/9876543210',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    payload: {
      id: '9876543210',
      mobileNo: '9876543210',
      name: 'Ananya',
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'someone-else',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID poisoning with invalid characters',
    operation: 'create',
    path: '/customers/invalid.id$123',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid 10-digit mobile number pattern',
    operation: 'create',
    path: '/customers/12345',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    payload: {
      id: '12345',
      mobileNo: '12345',
      name: 'Short Mobile',
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'owner-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Oversized customerName string exceeding 120 chars',
    operation: 'create',
    path: '/customers/9876543210',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    payload: {
      id: '9876543210',
      mobileNo: '9876543210',
      name: 'A'.repeat(121),
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'owner-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Tampering with immutable createdBy field on update',
    operation: 'update',
    path: '/soldPackages/sold_1',
    auth: { uid: 'mgr-1', email: 'mgr1@gmail.com', email_verified: true },
    payload: {
      createdBy: 'hijacked-uid',
      servicesUsedTotal: 1000,
      servicesCount: 1,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Updating disallowed packageValue field during service deduction',
    operation: 'update',
    path: '/soldPackages/sold_1',
    auth: { uid: 'mgr-1', email: 'mgr1@gmail.com', email_verified: true },
    payload: {
      packageValue: 1,
      servicesUsedTotal: 1000,
      servicesCount: 1,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphaned service visit created under non-existent soldPackage',
    operation: 'create',
    path: '/soldPackages/missing_pkg/services/srv_1',
    auth: { uid: 'owner-1', email: 'vallapuneni6@gmail.com', email_verified: true },
    payload: {
      id: 'srv_1',
      serviceName: 'Haircut',
      priceInclGst: 500,
      date: '2026-12-17',
      createdAt: '2026-12-17T00:00:00.000Z',
      createdBy: 'owner-1',
    },
    expected: 'PERMISSION_DENIED',
  },
];
