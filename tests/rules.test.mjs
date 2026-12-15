// Security Rules tests – run with: npm run test:rules (starts the Firestore + Storage emulators)
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collection, serverTimestamp, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getBytes } from 'firebase/storage';

let env;
const A = 'alice', B = 'bob', SUP = 'sara';
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-plantcheck',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db, 'users', A), { name: 'Alice A', empId: '1', dept: '', email: 'a@x.com', role: 'inspector' });
    await setDoc(doc(db, 'users', B), { name: 'Bob B', empId: '2', dept: '', email: 'b@x.com', role: 'inspector' });
    await setDoc(doc(db, 'users', SUP), { name: 'Sara S', empId: '3', dept: '', email: 's@x.com', role: 'supervisor' });
    await setDoc(doc(db, 'areas', 'mix'), { name: 'ห้องผสม', order: 0, items: [{ cat: 'c', text: 't1' }, { cat: 'c', text: 't2' }] });
  });
});
const as = (uid, email) => env.authenticatedContext(uid, { email: email || uid + '@x.com' }).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const insp = (uid, name, extra = {}) => ({
  areaId: 'mix', areaName: 'ห้องผสม', inspectorUid: uid, inspectorName: name, shift: 'กะ A',
  pass: 1, fail: 1, na: 0, total: 2, score: 50, answers: ['pass', 'fail'],
  fails: [{ i: 1, cat: 'c', text: 't2', note: 'n', photos: [] }], createdAt: serverTimestamp(), ...extra,
});
async function submitAs(uid, name, issueOverrides = {}) {
  const db = as(uid); const ir = doc(collection(db, 'inspections'));
  const b = writeBatch(db);
  b.set(ir, insp(uid, name));
  b.set(doc(collection(db, 'issues')), { inspectionId: ir.id, areaId: 'mix', areaName: 'ห้องผสม', itemIndex: 1, cat: 'c', text: 't2', note: 'n', photos: [], status: 'open', createdBy: uid, createdByName: name, createdAt: serverTimestamp(), ...issueOverrides });
  await b.commit(); return ir.id;
}

test('unauthenticated users cannot read anything', async () => {
  await assertFails(getDoc(doc(anon(), 'areas', 'mix')));
  await assertFails(getDocs(collection(anon(), 'inspections')));
  await assertFails(getDoc(doc(anon(), 'users', A)));
});

test('new user can create own profile only as inspector', async () => {
  const db = as('newbie', 'n@x.com');
  await assertFails(setDoc(doc(db, 'users', 'newbie'), { name: 'N', empId: '', dept: '', email: 'n@x.com', role: 'supervisor', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'users', 'other'), { name: 'N', empId: '', dept: '', email: 'n@x.com', role: 'inspector', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'users', 'newbie'), { name: 'N', empId: '', dept: '', email: 'fake@x.com', role: 'inspector', createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, 'users', 'newbie'), { name: 'N', empId: '', dept: '', email: 'n@x.com', role: 'inspector', createdAt: serverTimestamp() }));
});

test('inspector cannot promote self; can edit own name; supervisor can change roles', async () => {
  await assertFails(updateDoc(doc(as(A), 'users', A), { role: 'supervisor' }));
  await assertSucceeds(updateDoc(doc(as(A), 'users', A), { name: 'Alice New' }));
  await assertFails(updateDoc(doc(as(A), 'users', B), { name: 'hacked' }));
  await assertFails(updateDoc(doc(as(A), 'users', B), { role: 'supervisor' }));
  await assertSucceeds(updateDoc(doc(as(SUP), 'users', B), { role: 'supervisor' }));
  await assertFails(updateDoc(doc(as(SUP), 'users', A), { name: 'x' }));
});

test('only supervisors manage areas', async () => {
  await assertSucceeds(getDoc(doc(as(A), 'areas', 'mix')));
  await assertFails(setDoc(doc(as(A), 'areas', 'x'), { name: 'x', order: 1, items: [] }));
  await assertSucceeds(setDoc(doc(as(SUP), 'areas', 'x'), { name: 'x', order: 1, items: [] }));
});

test('inspector submits inspection + issue in own name; cannot impersonate or edit', async () => {
  const id = await assertSucceeds(submitAs(A, 'Alice A'));
  await assertFails(setDoc(doc(as(A), 'inspections', 'fake1'), insp(B, 'Bob B')));
  await assertFails(setDoc(doc(as(A), 'inspections', 'fake2'), insp(A, 'Someone Else')));
  await assertFails(setDoc(doc(as(A), 'inspections', 'fake3'), insp(A, 'Alice A', { score: 150 })));
  await assertFails(setDoc(doc(as(A), 'inspections', 'fake4'), insp(A, 'Alice A', { areaId: 'nope' })));
  await assertFails(setDoc(doc(as(A), 'inspections', 'fake5'), insp(A, 'Alice A', { createdAt: new Date(2020, 0, 1) })));
  const ids = await getDocs(collection(as(A), 'inspections'));
  const realId = ids.docs[0].id;
  await assertFails(updateDoc(doc(as(A), 'inspections', realId), { score: 100 }));
  await assertFails(deleteDoc(doc(as(A), 'inspections', realId)));
  await assertSucceeds(getDoc(doc(as(B), 'inspections', realId))); // shared dashboard
  await assertSucceeds(deleteDoc(doc(as(SUP), 'inspections', realId)));
});

test('issue must point at an inspection by the same user', async () => {
  const db = as(B);
  await assertFails(setDoc(doc(db, 'issues', 'i1'), { inspectionId: 'missing', status: 'open', createdBy: B, createdAt: serverTimestamp() }));
  await assertFails(submitAs(A, 'Alice A', { createdBy: B }));
  await assertFails(submitAs(A, 'Alice A', { status: 'resolved' }));
});

test('only supervisors close issues', async () => {
  await submitAs(A, 'Alice A');
  const is = await getDocs(collection(as(A), 'issues'));
  const iid = is.docs[0].id;
  const upd = uid => ({ status: 'resolved', resolvedBy: uid, resolvedByName: 'x', resolvedAt: serverTimestamp(), resolution: 'fixed' });
  await assertFails(updateDoc(doc(as(A), 'issues', iid), upd(A)));
  await assertFails(updateDoc(doc(as(SUP), 'issues', iid), { ...upd(SUP), text: 'changed' }));
  await assertSucceeds(updateDoc(doc(as(SUP), 'issues', iid), upd(SUP)));
});

test('drafts are private per user', async () => {
  await assertSucceeds(setDoc(doc(as(A), 'drafts', A), { mix: { ans: { 0: 'pass' } } }));
  await assertFails(getDoc(doc(as(B), 'drafts', A)));
  await assertFails(setDoc(doc(as(B), 'drafts', A), { mix: {} }));
});

test('firestore photos: owner-only create, size-limited', async () => {
  await assertSucceeds(setDoc(doc(as(A), 'photos', 'p1'), { owner: A, data: 'data:image/jpeg;base64,AAAA', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as(A), 'photos', 'p2'), { owner: B, data: 'data:image/jpeg;base64,AAAA', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as(A), 'photos', 'p3'), { owner: A, data: 'x'.repeat(900001), createdAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(as(B), 'photos', 'p1')));
  await assertFails(getDoc(doc(anon(), 'photos', 'p1')));
});

test('storage: upload only to own folder, images only, read requires sign-in', async () => {
  const st = uid => env.authenticatedContext(uid).storage();
  const img = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  await assertSucceeds(uploadBytes(ref(st(A), `photos/${A}/a.jpg`), img, { contentType: 'image/jpeg' }));
  await assertFails(uploadBytes(ref(st(A), `photos/${B}/a.jpg`), img, { contentType: 'image/jpeg' }));
  await assertFails(uploadBytes(ref(st(A), `photos/${A}/a.txt`), img, { contentType: 'text/plain' }));
  await assertFails(uploadBytes(ref(st(A), `photos/${A}/a.jpg`), img, { contentType: 'image/jpeg' })); // immutable
  await assertSucceeds(getBytes(ref(st(B), `photos/${A}/a.jpg`)));
  await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), `photos/${A}/a.jpg`)));
  await assertFails(uploadBytes(ref(st(A), `other/x.jpg`), img, { contentType: 'image/jpeg' }));
});
