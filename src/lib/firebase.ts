import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { UserRole } from '../shared/types';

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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    providerInfo: { providerId: string; displayName: string | null; email: string | null }[];
  };
}

const rawCfg = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const envOverrideActive = Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID);
const cfg = envOverrideActive
  ? {
      ...rawCfg,
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
      authDomain:
        (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string) ||
        `${import.meta.env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
      storageBucket:
        (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string) ||
        `${import.meta.env.VITE_FIREBASE_PROJECT_ID}.firebasestorage.app`,
      messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || rawCfg.messagingSenderId,
      appId: (import.meta.env.VITE_FIREBASE_APP_ID as string) || rawCfg.appId,
      firestoreDatabaseId: (import.meta.env.VITE_FIREBASE_DATABASE_ID as string) || '(default)',
    }
  : rawCfg;

const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
export const auth = getAuth(app);
export const db = getFirestore(
  app,
  cfg.firestoreDatabaseId || 'ai-studio-5791098d-6842-4915-9d33-3e53282628e2'
);
export const firebaseProjectId = cfg.projectId;
export const firebaseAuthDomain = cfg.authDomain;
export const firebaseOAuthClientId = rawCfg.oAuthClientId || '';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.create',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/contacts.readonly',
];

// Strictly in-memory OAuth access token cache (NEVER localStorage or sessionStorage)
let inMemoryWorkspaceToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

export function getWorkspaceAccessToken(): string | null {
  return inMemoryWorkspaceToken;
}

export function setWorkspaceAccessToken(token: string | null) {
  inMemoryWorkspaceToken = token;
  for (const listener of tokenListeners) {
    listener(token);
  }
}

export function subscribeWorkspaceToken(cb: (token: string | null) => void): () => void {
  tokenListeners.add(cb);
  cb(inMemoryWorkspaceToken);
  return () => {
    tokenListeners.delete(cb);
  };
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    setWorkspaceAccessToken(null);
  }
});

// ============================================================================
// REDIRECT-BASED GOOGLE AUTH STATE HELPERS (Non-sensitive UI intent only)
// ============================================================================

const REDIRECT_INTENT_KEY = 'resqflow_google_redirect_intent';
const REDIRECT_INTENT_TTL_MS = 10 * 60 * 1000;

export interface GoogleRedirectIntent {
  next: string;
  startedAt: number;
}

export function markGoogleRedirectPending(nextPath: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const payload: GoogleRedirectIntent = {
        next: nextPath || '/dashboard',
        startedAt: Date.now(),
      };
      sessionStorage.setItem(REDIRECT_INTENT_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function readGoogleRedirectPending(): GoogleRedirectIntent | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(REDIRECT_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleRedirectIntent>;
    if (!parsed || typeof parsed.startedAt !== 'number') {
      sessionStorage.removeItem(REDIRECT_INTENT_KEY);
      return null;
    }
    if (Date.now() - parsed.startedAt > REDIRECT_INTENT_TTL_MS) {
      sessionStorage.removeItem(REDIRECT_INTENT_KEY);
      return null;
    }
    return {
      next: typeof parsed.next === 'string' ? parsed.next : '/dashboard',
      startedAt: parsed.startedAt,
    };
  } catch {
    return null;
  }
}

export function clearGoogleRedirectPending(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(REDIRECT_INTENT_KEY);
    }
  } catch {
    // Ignore
  }
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    // Cross-origin frame access throws SecurityError -> definitely embedded in an iframe
    return true;
  }
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  switch (code) {
    case 'auth/redirect-cancelled-by-user':
      return 'Google Sign-In was cancelled before completing authorization. Click below to try again.';
    case 'auth/redirect-operation-pending':
      return 'A Google Sign-In redirect is already in progress. Please wait for it to finish.';
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'current host'}) is not yet authorized in Firebase project "${firebaseProjectId}". Add it under Firebase Console → Authentication → Settings → Authorized domains, or sign in with email & password.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is currently disabled in the Firebase project configuration. Enable Google under Firebase Console → Authentication → Sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Authentication. Check your internet connection and retry.';
    case 'auth/user-disabled':
      return 'This account has been disabled by an administrator.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage is disabled or restricted, which prevented completing the Google redirect. Enable cookies/storage for this site or sign in with email and password.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google authorization window was closed before finishing. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Another Google authorization request is already open.';
    case 'auth/popup-blocked':
      return 'The browser blocked the Workspace authorization window. Please allow popups for Google Workspace Hub.';
    default:
      if (rawMessage.includes('auth/unauthorized-domain')) {
        return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'current host'}) must be added to Firebase Authorized Domains for project "${firebaseProjectId}".`;
      }
      return rawMessage || 'Google authentication failed. Please try again.';
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      providerInfo:
        auth.currentUser?.providerData.map((p) => ({
          providerId: p.providerId,
          displayName: p.displayName,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; message: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, message: 'Firestore connection verified.' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { ok: false, message: 'Firestore client offline — verify Firebase database configuration.' };
    }
    return { ok: true, message: 'Firestore reachable.' };
  }
}

/**
 * Idempotently initializes or updates a user's Firestore profile in strict compliance
 * with firestore.rules:
 *  - Public /users/{uid}: uid, displayName, orgId, role, createdAt, updatedAt (NO email PII)
 *  - Private /users/{uid}/private/profile: uid, email, updatedAt
 * Existing role, orgId, and createdAt are never overwritten.
 */
export async function syncFirestoreUserProfile(
  user: User,
  assignedRole: UserRole = 'field_responder'
): Promise<void> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'profile');
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Responder').trim().slice(0, 120);

  try {
    const existing = await getDoc(userRef);
    if (!existing.exists()) {
      const safeCreateRole: UserRole =
        assignedRole === 'field_responder' || assignedRole === 'citizen_reporter'
          ? assignedRole
          : 'field_responder';
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        orgId: 'org-central-cmd',
        role: safeCreateRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          displayName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    if (user.email) {
      await setDoc(
        privateRef,
        {
          uid: user.uid,
          email: user.email,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch {
    // Non-fatal if Firestore rules restrict elevated profile fields; server session remains authoritative
  }
}

/**
 * Primary Google Sign-In & Sign-Up flow using Firebase popup (`signInWithPopup`).
 * Identity scopes only. Highly reliable on cross-origin deployments (like Vercel)
 * and immune to third-party cookie/storage partitioning blocks.
 */
export async function signInWithGoogleIdentity(): Promise<{
  user: User;
  idToken: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const idToken = await result.user.getIdToken();
  return { user: result.user, idToken };
}

/**
 * Secondary/fallback Google Sign-In flow using Firebase's redirect-based OAuth navigation
 * (`signInWithRedirect`) when popups are explicitly blocked by the browser.
 */
export async function startGoogleSignInRedirect(nextPath = '/dashboard'): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  markGoogleRedirectPending(nextPath);
  try {
    await signInWithRedirect(auth, provider);
  } catch (err) {
    clearGoogleRedirectPending();
    throw err;
  }
}

export type GoogleRedirectOutcome =
  | { status: 'success'; user: User; idToken: string }
  | { status: 'none' }
  | { status: 'error'; error: string };

/**
 * Resolves a completed Firebase OAuth redirect callback (`getRedirectResult`).
 * Surfaces real Firebase Auth provider errors rather than swallowing them.
 */
export async function consumeGoogleRedirectResult(): Promise<GoogleRedirectOutcome> {
  try {
    const result = await getRedirectResult(auth);
    if (!result?.user) {
      return { status: 'none' };
    }
    const idToken = await result.user.getIdToken();
    return { status: 'success', user: result.user, idToken };
  } catch (err) {
    return { status: 'error', error: mapFirebaseAuthError(err) };
  }
}

/**
 * Opt-in Google Workspace OAuth authorization used exclusively inside WorkspaceHubView
 * to unlock Drive, Sheets, Gmail, Calendar, Docs, Slides, Tasks, Chat, Forms, Meet, Contacts.
 */
export async function signInWithGoogleWorkspace(includeWorkspaceScopes = true): Promise<{
  user: User;
  accessToken: string | null;
  idToken: string;
}> {
  const provider = new GoogleAuthProvider();
  if (includeWorkspaceScopes) {
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
  }
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken || null;
  if (accessToken) {
    setWorkspaceAccessToken(accessToken);
  }
  const idToken = await result.user.getIdToken();
  await syncFirestoreUserProfile(result.user);
  return { user: result.user, accessToken, idToken };
}

export async function signOutGoogle(): Promise<void> {
  clearGoogleRedirectPending();
  setWorkspaceAccessToken(null);
  try {
    await signOut(auth);
  } catch {
    // Ignore if Firebase user was not signed in (e.g. email/password session)
  }
}

// ============================================================================
// FIELD NOTES IN FIRESTORE (Replaces Enterprise-only Google Keep API)
// ============================================================================

export interface FieldNote {
  id: string;
  title: string;
  content: string;
  incidentId?: string;
  ownerId: string;
  createdAt: string;
}

export function subscribeFieldNotes(uid: string, onUpdate: (notes: FieldNote[]) => void, onError?: (err: string) => void) {
  const path = 'field_notes';
  const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const notes: FieldNote[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || 'Untitled Field Note'),
          content: String(data.content || ''),
          incidentId: data.incidentId ? String(data.incidentId) : undefined,
          ownerId: String(data.ownerId || uid),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : String(data.createdAt || new Date().toISOString()),
        };
      });
      onUpdate(notes);
    },
    (err) => {
      if (onError) onError(err.message);
    }
  );
}

export async function createFieldNote(uid: string, title: string, content: string, incidentId?: string) {
  const path = 'field_notes';
  try {
    await addDoc(collection(db, path), {
      title: title.trim(),
      content: content.trim(),
      incidentId: incidentId || '',
      ownerId: uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteFieldNote(noteId: string) {
  const path = `field_notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'field_notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
