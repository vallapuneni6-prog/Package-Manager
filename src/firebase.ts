import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyB7AELV5O2l3n1KTIlCDS4GErBwUIBkGaA',
  authDomain: 'package-manager-136c3.firebaseapp.com',
  projectId: 'package-manager-136c3',
  storageBucket: 'package-manager-136c3.firebasestorage.app',
  messagingSenderId: '772636372402',
  appId: '1:772636372402:web:1c9472464b5f5d320308ab',
};

const FIRESTORE_DATABASE_ID =
  'ai-studio-salonpackagemana-716c5f22-def2-4ed8-b71a-c09fae7541d0';

export const OWNER_EMAIL = 'vallapuneni6@gmail.com';
export const SUPER_OWNER_EMAIL = 'vallapuneni@live.com';
export const CRUD_OWNER_USERNAME = 'vallapuneni6';
export const SUPER_OWNER_USERNAME = 'vallapuneni';
export const SYNTHETIC_EMAIL_DOMAIN = 'staff.naturals.local';
export const USERNAME_PATTERN = /^[a-z0-9_-]{3,32}$/;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

const app = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp()
  : initializeApp(firebaseConfig);

export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);

export async function provisionEmailPasswordAccount(
  email: string,
  password: string,
  accountType: 'owner' | 'manager' = 'manager'
): Promise<string> {
  const secondaryName = 'staffProvisioner';
  const secondaryApp = getApps().some((a) => a.name === secondaryName)
    ? getApp(secondaryName)
    : initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim().toLowerCase(),
      password
    );
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return uid;
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        `Email/Password sign-in is not enabled yet in Firebase Authentication. Enable "Email/Password" under Authentication > Sign-in method in Firebase Console (${FIREBASE_PROJECT_ID}) and try again.`
      );
    }
    if (code === 'auth/email-already-in-use') {
      throw new Error(
        'This username is already in use. Please choose a different username.'
      );
    }
    if (code === 'auth/weak-password') {
      throw new Error('Password must be at least 6 characters.');
    }
    throw error instanceof Error
      ? error
      : new Error(`Unable to provision ${accountType} login credentials.`);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(username));
}

export function usernameToAuthEmail(username: string): string {
  const clean = normalizeUsername(username);
  if (clean === CRUD_OWNER_USERNAME) return OWNER_EMAIL;
  if (clean === SUPER_OWNER_USERNAME) return SUPER_OWNER_EMAIL;
  return `${clean}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function emailToUsername(email: string): string {
  const clean = email.trim().toLowerCase();
  if (clean === OWNER_EMAIL) return CRUD_OWNER_USERNAME;
  if (clean === SUPER_OWNER_EMAIL) return SUPER_OWNER_USERNAME;
  if (clean.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)) {
    return clean.slice(0, -(`@${SYNTHETIC_EMAIL_DOMAIN}`.length));
  }
  const localPart = clean.split('@')[0] || clean;
  return localPart.replace(/[^a-z0-9_-]/g, '_');
}

export function emailToManagerId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
}

export async function hashPasscode(secret: string): Promise<string> {
  const clean = secret.trim();
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(clean);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let fallback = 0;
  for (let i = 0; i < clean.length; i += 1) {
    fallback = (fallback * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return `h_${fallback.toString(16)}`;
}
