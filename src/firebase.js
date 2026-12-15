// Firebase initialisation. All values come from Vite env vars (VITE_*), see .env.example.
// The Firebase web config is not a secret (it ships to every browser); access is enforced by Security Rules.
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, memoryLocalCache } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';

const env = import.meta.env;
export const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
export const useEmulators = env.VITE_USE_EMULATORS === 'true';
export const configured = Boolean(config.apiKey && config.projectId && config.appId);
// 'storage' = Firebase Cloud Storage (needs a bucket; new projects need the Blaze plan for it)
// 'firestore' = small compressed images saved as documents in Firestore (works on the free Spark plan)
export const photoBackend = (env.VITE_PHOTO_BACKEND || (config.storageBucket ? 'storage' : 'firestore')).toLowerCase();

export let app, auth, db, storage;
if (configured) {
  app = initializeApp(config);
  auth = getAuth(app);
  let cache;
  try { cache = persistentLocalCache({ tabManager: persistentMultipleTabManager() }); } catch { cache = memoryLocalCache(); }
  db = initializeFirestore(app, { localCache: useEmulators ? memoryLocalCache() : cache });
  if (photoBackend === 'storage') storage = getStorage(app);
  if (useEmulators) {
    const host = env.VITE_EMULATOR_HOST || '127.0.0.1';
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8080);
    if (storage) connectStorageEmulator(storage, host, 9199);
  }
}
