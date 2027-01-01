import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

const canUseIndexedDb =
  typeof window !== 'undefined' && typeof indexedDB !== 'undefined' && indexedDB !== null;

let firestorePersistentCache = false;
function createDb() {
  const baseSettings = {
    experimentalForceLongPolling: true,
    ignoreUndefinedProperties: true,
  };
  if (canUseIndexedDb) {
    try {
      const instance = initializeFirestore(
        app,
        {
          ...baseSettings,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        },
        firebaseConfig.firestoreDatabaseId
      );
      firestorePersistentCache = true;
      return instance;
    } catch {
      // Fall back to in-memory cache if IndexedDB is blocked in a restricted iframe/private context
    }
  }
  return initializeFirestore(
    app,
    {
      ...baseSettings,
      localCache: memoryLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId
  );
}

export const db = createDb();
export const isFirestorePersistentCacheEnabled = firestorePersistentCache;
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(attempt = 0): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';

    // A permission-denied response confirms Firestore is reachable and configured correctly.
    if (code === 'permission-denied' || /permission[- ]denied|insufficient permissions/i.test(message)) {
      return;
    }

    const isTransientNetworkError =
      /auth\/network-request-failed|unavailable|network|fetch/i.test(message) ||
      code === 'unavailable';

    if (isTransientNetworkError) {
      if (attempt < 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return testFirestoreConnection(attempt + 1);
      }
      console.warn('Connexion Firestore temporairement ralentie (auth/réseau). Nouvel essai automatique.');
      return;
    }

    if (message.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      if (attempt < 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return testFirestoreConnection(attempt + 1);
      }
      console.error('Please check your Firebase configuration.');
    }
  }
}
