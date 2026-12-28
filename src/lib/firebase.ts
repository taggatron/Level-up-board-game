import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { deleteDoc, doc, getFirestore, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function hasValidFirebaseConfig(): boolean {
  const cfg = firebaseConfig as Record<string, unknown>;
  return Boolean(
    cfg &&
      typeof cfg.projectId === 'string' &&
      cfg.projectId.trim() &&
      typeof cfg.apiKey === 'string' &&
      cfg.apiKey.trim(),
  );
}

export function isOnlineMultiplayerAvailable(): boolean {
  return hasValidFirebaseConfig();
}

export function getFirebaseApp(): FirebaseApp | null {
  if (cachedApp) return cachedApp;
  if (!hasValidFirebaseConfig()) return null;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

/**
 * Initializes Firebase Auth safely for Capacitor iOS WKWebView & Android WebView:
 * omits `popupRedirectResolver` (which can stall or trigger external script loads in WKWebView)
 * and uses IndexedDB + localStorage persistence.
 */
export function getOnlineAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  if (!app) return null;
  try {
    cachedAuth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: undefined,
    });
  } catch {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function getOnlineDb(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  if (!app) return null;
  const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
  cachedDb = dbId ? getFirestore(app, dbId) : getFirestore(app);
  return cachedDb;
}

export function subscribeOnlineAuth(listener: (user: User | null) => void): () => void {
  const auth = getOnlineAuth();
  if (!auth) return () => {};
  return onAuthStateChanged(auth, listener);
}

export async function signInOnlineGuest(): Promise<User> {
  const auth = getOnlineAuth();
  if (!auth) {
    throw new Error('Online multiplayer is unavailable in this build.');
  }
  if (auth.currentUser) return auth.currentUser;
  const cred = await signInAnonymously(auth);
  return cred.user;
}

export async function signInOnlineEmail(email: string, password: string): Promise<User> {
  const auth = getOnlineAuth();
  if (!auth) {
    throw new Error('Online multiplayer is unavailable in this build.');
  }
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('Please enter both an email address and password.');
  }
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

export async function signUpOnlineEmail(email: string, password: string): Promise<User> {
  const auth = getOnlineAuth();
  if (!auth) {
    throw new Error('Online multiplayer is unavailable in this build.');
  }
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('Please enter both an email address and password.');
  }
  if (auth.currentUser?.isAnonymous) {
    const emailCred = EmailAuthProvider.credential(cleanEmail, password);
    const linked = await linkWithCredential(auth.currentUser, emailCred);
    return linked.user;
  }
  const created = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  return created.user;
}

export async function signOutOnline(): Promise<void> {
  const auth = getOnlineAuth();
  if (!auth?.currentUser) return;
  await firebaseSignOut(auth);
}

export async function reauthenticateOnlineEmail(password: string): Promise<void> {
  const auth = getOnlineAuth();
  const user = auth?.currentUser;
  if (!user || !user.email) {
    throw new Error('No email account is currently signed in.');
  }
  if (!password) {
    throw new Error('Please enter your password to confirm deletion.');
  }
  const cred = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, cred);
}

/**
 * Deletes the currently signed-in online account and profile document (App Store Guideline 5.1.1(v)
 * and Play Store Data Deletion policy).
 */
export async function deleteOnlineAccount(): Promise<void> {
  const auth = getOnlineAuth();
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('No active online account to delete.');
  }
  const db = getOnlineDb();
  if (db) {
    await deleteDoc(doc(db, 'users', user.uid)).catch(() => {});
  }
  await deleteUser(user);
}

export function isRequiresRecentLoginError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    String((err as { code?: unknown }).code ?? '') === 'auth/requires-recent-login'
  );
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
    case 'auth/credential-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/requires-recent-login':
      return 'Please enter your password or sign back in to confirm account deletion.';
    case 'auth/network-request-failed':
      return 'No internet connection. Solo vs Bot and Pass & Play work offline anytime.';
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return 'This sign-in method is currently disabled on the server. Try Email Sign-In or play offline Solo / Pass & Play.';
    default:
      return err instanceof Error ? err.message : 'Unable to connect right now.';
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

export function formatFirestoreError(error: unknown, operationType: OperationType, path: string | null): string {
  const base = error instanceof Error ? error.message : String(error);
  if (/permission|insufficient/i.test(base)) {
    return 'Room action could not be completed. Please refresh or create a new room.';
  }
  if (/offline|unavailable|network/i.test(base)) {
    return 'Network unavailable. Check your connection or play offline Solo vs Bot.';
  }
  return `Online sync error (${operationType}${path ? `: ${path}` : ''}): ${base}`;
}
