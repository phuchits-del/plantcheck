// Data layer: every read/write to Firebase goes through this file.
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut, updateProfile,
} from 'firebase/auth';
import {
  doc, getDoc, setDoc, updateDoc, addDoc, collection, query, where, orderBy, limit,
  onSnapshot, serverTimestamp, writeBatch, deleteField, Timestamp,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, db, storage, photoBackend } from './firebase.js';
import { DEFAULT_AREAS } from './defaults.js';

const tsMs = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : (typeof v === 'number' ? v : Date.now());

/* ---------- auth ---------- */
export const onAuth = cb => onAuthStateChanged(auth, cb);
export const login = (email, pw) => signInWithEmailAndPassword(auth, email.trim(), pw);
export const logout = () => signOut(auth);
export const resetPassword = email => sendPasswordResetEmail(auth, email.trim());

export async function register({ name, empId, dept, email, pw }) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), pw);
  await updateProfile(cred.user, { displayName: name });
  await createProfile(cred.user, { name, empId, dept });
  return cred.user;
}

// Every new account starts as 'inspector'. Security Rules refuse any other role on create;
// a supervisor (or the Firebase Console) promotes users later.
export async function createProfile(user, extra = {}) {
  const r = doc(db, 'users', user.uid);
  const snap = await getDoc(r);
  if (snap.exists()) return;
  await setDoc(r, {
    name: (extra.name || user.displayName || user.email.split('@')[0]).slice(0, 80),
    empId: (extra.empId || '').slice(0, 30),
    dept: (extra.dept || '').slice(0, 80),
    email: user.email,
    role: 'inspector',
    createdAt: serverTimestamp(),
  });
}

// Waits for the server-confirmed profile (not just the local pending write) so that rules depending on it pass.
export const watchProfile = (uid, cb, err) => onSnapshot(doc(db, 'users', uid), { includeMetadataChanges: true }, s => {
  if (s.metadata.hasPendingWrites) return;
  cb(s.exists() ? { uid, ...s.data() } : null);
}, err);
export const updateMyProfile = (uid, data) => updateDoc(doc(db, 'users', uid), data);

/* ---------- areas ---------- */
export const watchAreas = (cb, err) => onSnapshot(query(collection(db, 'areas'), orderBy('order')),
  s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err);

export async function seedAreas() {
  const b = writeBatch(db);
  DEFAULT_AREAS.forEach((a, i) => b.set(doc(db, 'areas', a.id), {
    name: a.name, en: a.en, zone: a.zone, icon: a.icon, order: i,
    items: a.items.map(([cat, text]) => ({ cat, text })),
    updatedAt: serverTimestamp(),
  }));
  await b.commit();
}

/* ---------- inspections & issues ---------- */
export function watchInspections(days, cb, err) {
  const since = Timestamp.fromMillis(Date.now() - days * 864e5);
  const q = query(collection(db, 'inspections'), where('createdAt', '>=', since), orderBy('createdAt', 'desc'), limit(500));
  return onSnapshot(q, { includeMetadataChanges: true }, s => cb(s.docs.map(d => {
    const x = d.data({ serverTimestamps: 'estimate' });
    return {
      id: d.id, area: x.areaId, areaName: x.areaName, t: tsMs(x.createdAt), by: x.inspectorName, uid: x.inspectorUid,
      shift: x.shift, pass: x.pass, fail: x.fail, na: x.na, total: x.total, score: x.score,
      fails: (x.fails || []).map(f => ({ i: f.i, t: f.text, c: f.cat, n: f.note, photos: f.photos || [] })),
      pending: d.metadata.hasPendingWrites,
    };
  }), s.metadata.fromCache), err);
}

export const watchIssues = (cb, err) => onSnapshot(query(collection(db, 'issues'), where('status', '==', 'open'), limit(300)),
  s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, ...x, t: tsMs(x.createdAt) }; })
    .sort((a, b) => b.t - a.t)), err);

export const watchIssuesOf = (inspectionId, cb) => onSnapshot(query(collection(db, 'issues'), where('inspectionId', '==', inspectionId)),
  s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, ...x, t: tsMs(x.createdAt), rt: x.resolvedAt ? tsMs(x.resolvedAt) : null }; })));

export async function submitInspection({ area, draft, me, shift }) {
  const items = area.items;
  const ans = draft.ans || {}, notes = draft.notes || {}, photos = draft.photos || {};
  const idx = items.map((_, i) => i);
  const fails = idx.filter(i => ans[i] === 'fail').map(i => ({
    i, cat: items[i].cat, text: items[i].text, note: (notes[i] || '').trim().slice(0, 1000), photos: (photos[i] || []).slice(0, 6),
  }));
  const na = idx.filter(i => ans[i] === 'na').length;
  const pass = idx.filter(i => ans[i] === 'pass').length;
  const score = pass + fails.length ? Math.round(pass / (pass + fails.length) * 100) : 100;
  const insRef = doc(collection(db, 'inspections'));
  const b = writeBatch(db);
  b.set(insRef, {
    areaId: area.id, areaName: area.name, zone: area.zone || '',
    inspectorUid: me.uid, inspectorName: me.name, shift,
    pass, fail: fails.length, na, total: items.length, score,
    answers: idx.map(i => ans[i]),
    fails,
    createdAt: serverTimestamp(),
  });
  fails.forEach(f => b.set(doc(collection(db, 'issues')), {
    inspectionId: insRef.id, areaId: area.id, areaName: area.name, itemIndex: f.i,
    cat: f.cat, text: f.text, note: f.note, photos: f.photos,
    status: 'open', createdBy: me.uid, createdByName: me.name, createdAt: serverTimestamp(),
  }));
  b.set(doc(db, 'drafts', me.uid), { [area.id]: deleteField(), updatedAt: serverTimestamp() }, { merge: true });
  // Resolve once written to the local cache; the server sync continues in the background (offline-safe).
  const p = b.commit();
  await Promise.race([p, new Promise(r => setTimeout(r, navigator.onLine ? 8000 : 300))]);
  return { id: insRef.id, synced: p };
}

export const resolveIssue = (id, me, resolution) => updateDoc(doc(db, 'issues', id), {
  status: 'resolved', resolvedBy: me.uid, resolvedByName: me.name, resolvedAt: serverTimestamp(), resolution: (resolution || '').slice(0, 500),
});

/* ---------- drafts (per user, synced across devices) ---------- */
export const watchDrafts = (uid, cb) => onSnapshot(doc(db, 'drafts', uid), s => {
  const d = s.exists() ? s.data() : {}; delete d.updatedAt; cb(d);
});
export const saveDraft = (uid, areaId, draft) => setDoc(doc(db, 'drafts', uid), {
  [areaId]: { ans: draft.ans || {}, notes: draft.notes || {}, photos: draft.photos || {} }, updatedAt: serverTimestamp(),
}, { merge: true });
export const clearDraft = (uid, areaId) => setDoc(doc(db, 'drafts', uid), { [areaId]: deleteField(), updatedAt: serverTimestamp() }, { merge: true });

/* ---------- photos ---------- */
function compress(file, max, q, square = false) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      if (square) {
        const m = Math.min(im.width, im.height), z = Math.min(max, m); c.width = c.height = z;
        g.drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, z, z);
      } else {
        const k = Math.min(1, max / Math.max(im.width, im.height));
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        g.drawImage(im, 0, 0, c.width, c.height);
      }
      URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', q);
    };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ')); };
    im.src = u;
  });
}
const blobToDataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Returns a small JSON-safe reference saved in Firestore: {url, path} (Storage) or {fs: photoDocId} (Firestore backend)
export async function uploadPhoto(uid, file) {
  if (photoBackend === 'storage') {
    const blob = await compress(file, 1600, 0.82);
    const path = `photos/${uid}/${rid()}.jpg`;
    const r = ref(storage, path);
    await uploadBytes(r, blob, { contentType: 'image/jpeg' });
    return { url: await getDownloadURL(r), path };
  }
  const blob = await compress(file, 1024, 0.7);
  const data = await blobToDataURL(blob);
  const d = await addDoc(collection(db, 'photos'), { owner: uid, data, createdAt: serverTimestamp() });
  photoCache.set(d.id, data);
  return { fs: d.id };
}

const photoCache = new Map();
export async function photoURL(p) {
  if (!p) return '';
  if (p.url) return p.url;
  if (!p.fs) return '';
  if (photoCache.has(p.fs)) return photoCache.get(p.fs);
  const s = await getDoc(doc(db, 'photos', p.fs));
  const u = s.exists() ? s.data().data : '';
  photoCache.set(p.fs, u);
  return u;
}

export async function uploadAvatar(uid, file) {
  if (photoBackend === 'storage') {
    const blob = await compress(file, 400, 0.85, true);
    const r = ref(storage, `avatars/${uid}/avatar.jpg`);
    await uploadBytes(r, blob, { contentType: 'image/jpeg' });
    return updateMyProfile(uid, { avatar: await getDownloadURL(r) + '&v=' + Date.now() });
  }
  const blob = await compress(file, 240, 0.8, true);
  return updateMyProfile(uid, { avatar: await blobToDataURL(blob) });
}
export const removeAvatar = uid => updateMyProfile(uid, { avatar: deleteField() });
