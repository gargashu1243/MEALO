'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

const app: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

const globalForFirestore = globalThis as typeof globalThis & {
  __mealoFirestoreDb?: Firestore;
};

function getOrInitializeFirestore(): Firestore {
  if (globalForFirestore.__mealoFirestoreDb) {
    return globalForFirestore.__mealoFirestoreDb;
  }

  let instance: Firestore;
  try {
    instance = initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    instance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }

  globalForFirestore.__mealoFirestoreDb = instance;
  return instance;
}

export const db: Firestore = getOrInitializeFirestore();
export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export { app, firebaseConfig };
