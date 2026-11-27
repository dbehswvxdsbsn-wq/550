import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  Firestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

const configModules = import.meta.glob<
  { default?: Partial<FirebaseAppletConfig> } & Partial<FirebaseAppletConfig>
>('../../firebase-applet-config.json', { eager: true });
const rawConfigModule = Object.values(configModules)[0];
const appletFirebaseConfig: Partial<FirebaseAppletConfig> =
  rawConfigModule?.default || rawConfigModule || {};

const resolvedFirebaseConfig: FirebaseAppletConfig = {
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim() || appletFirebaseConfig.projectId || '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim() || appletFirebaseConfig.appId || '',
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim() || appletFirebaseConfig.apiKey || '',
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim() ||
    appletFirebaseConfig.authDomain ||
    '',
  firestoreDatabaseId:
    (import.meta.env.VITE_FIREBASE_DATABASE_ID || '').trim() ||
    appletFirebaseConfig.firestoreDatabaseId ||
    '',
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim() ||
    appletFirebaseConfig.storageBucket ||
    '',
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim() ||
    appletFirebaseConfig.messagingSenderId ||
    '',
  measurementId: appletFirebaseConfig.measurementId || '',
  oAuthClientId: appletFirebaseConfig.oAuthClientId || '',
  recaptchaSiteKey: appletFirebaseConfig.recaptchaSiteKey || '',
};

export const firebaseConfig = resolvedFirebaseConfig;
export const app: FirebaseApp = initializeApp(resolvedFirebaseConfig);
export const db: Firestore = resolvedFirebaseConfig.firestoreDatabaseId
  ? getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId)
  : getFirestore(app);
export const auth: Auth = getAuth(app);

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

export type FirebaseConnectionState = 'connecting' | 'connected' | 'offline' | 'error';

export interface FirebaseStatusSnapshot {
  state: FirebaseConnectionState;
  projectId: string;
  databaseId: string;
  lastError?: string;
  checkedAt: number;
}

let currentStatus: FirebaseStatusSnapshot = {
  state: 'connecting',
  projectId: resolvedFirebaseConfig.projectId,
  databaseId: resolvedFirebaseConfig.firestoreDatabaseId || '(default)',
  checkedAt: Date.now(),
};

const statusListeners = new Set<(status: FirebaseStatusSnapshot) => void>();

function updateFirebaseStatus(patch: Partial<FirebaseStatusSnapshot>): void {
  currentStatus = {
    ...currentStatus,
    ...patch,
    checkedAt: Date.now(),
  };
  statusListeners.forEach((cb) => {
    try {
      cb(currentStatus);
    } catch {
      // ignore listener failures
    }
  });
}

export function getFirebaseStatus(): FirebaseStatusSnapshot {
  return currentStatus;
}

export function subscribeToFirebaseStatus(
  cb: (status: FirebaseStatusSnapshot) => void
): () => void {
  statusListeners.add(cb);
  cb(currentStatus);
  return () => {
    statusListeners.delete(cb);
  };
}

export async function testConnection(): Promise<FirebaseStatusSnapshot> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    updateFirebaseStatus({ state: 'connected', lastError: undefined });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      updateFirebaseStatus({
        state: 'offline',
        lastError: 'Please check your Firebase configuration.',
      });
    } else if (message.toLowerCase().includes('permission')) {
      // Server responded (online), rules rejected test doc
      updateFirebaseStatus({ state: 'connected', lastError: undefined });
    } else {
      updateFirebaseStatus({ state: 'error', lastError: message });
    }
  }
  return currentStatus;
}

void testConnection();

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function registerWithFirebaseEmail(
  email: string,
  password: string
): Promise<FirebaseUser> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (credential.user && !credential.user.emailVerified) {
    void sendEmailVerification(credential.user).catch(() => {
      // ignore optional verification email failure
    });
  }
  return credential.user;
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string
): Promise<FirebaseUser> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeToFirebaseAuth(
  cb: (user: FirebaseUser | null) => void
): () => void {
  return onAuthStateChanged(auth, cb);
}

export const BOOTSTRAPPED_ADMIN_EMAILS = new Set(
  [
    'dbehswvxdsbsn@gmail.com',
    'hhsiggidfhkgogfc@gmail.com',
    (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase(),
  ].filter(Boolean)
);

export function isVerifiedFirebaseAdmin(user: FirebaseUser | null | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return BOOTSTRAPPED_ADMIN_EMAILS.has(user.email.trim().toLowerCase());
}

export type { FirebaseUser };
