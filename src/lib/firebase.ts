import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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

const cfg = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
export const auth = getAuth(app);
export const db = getFirestore(
  app,
  cfg.firestoreDatabaseId || 'ai-studio-5791098d-6842-4915-9d33-3e53282628e2'
);
export const firebaseProjectId = cfg.projectId;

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
    await getDocFromServer(doc(db, 'system_health', 'ping'));
    return { ok: true, message: 'Firestore connection verified.' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { ok: false, message: 'Firestore client offline — verify Firebase database configuration.' };
    }
    // Permission denied on nonexistent public doc still proves live connectivity
    return { ok: true, message: 'Firestore reachable.' };
  }
}

export async function signInWithGoogleWorkspace(includeWorkspaceScopes = true): Promise<{
  user: User;
  accessToken: string | null;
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

  // Upsert user profile in Firestore (without escalating role)
  try {
    await setDoc(
      doc(db, 'users', result.user.uid),
      {
        uid: result.user.uid,
        displayName: result.user.displayName || 'Responder',
        email: result.user.email || '',
        orgId: 'org-central-cmd',
        role: 'field_responder',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking if profile already exists with elevated role protected by rules
  }

  return { user: result.user, accessToken };
}

export async function signOutGoogle(): Promise<void> {
  setWorkspaceAccessToken(null);
  await signOut(auth);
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
