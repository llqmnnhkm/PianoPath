// Optional copy in Firebase, so My songs, the Book and best scores follow each person to their other devices.
// Everyone signs in with their own Google account; their entries live under users/{uid}/songs and users/{uid}/book,
// which the Firestore rules let only them read or write. Without a config in firebase-config.js, nothing here loads.
import { firebaseConfig } from './firebase-config.js';
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0/';
let fa, fs, auth, store, uid = null;

export const signedIn = () => !!uid;

// Load Firebase and call onUser(user or null) now and on every sign-in or sign-out.
export async function startCloud(onUser) {
  if (!firebaseConfig) return;
  const [{ initializeApp }, a, f] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${SDK}firebase-${m}.js`)));
  const app = initializeApp(firebaseConfig);
  fa = a; fs = f; auth = a.getAuth(app);
  store = f.initializeFirestore(app, { ignoreUndefinedProperties: true });
  a.onAuthStateChanged(auth, u => { uid = u?.uid ?? null; onUser(u); });
}
export const signIn = () => fa.signInWithPopup(auth, new fa.GoogleAuthProvider());
export const signOut = () => fa.signOut(auth);

const ref = (kind, name) => fs.doc(store, 'users', uid, kind, encodeURIComponent(name)); // a name may hold '/'
// One entry ({ name, buffer, … }); the file goes in as bytes. Firestore refuses documents over 1 MB.
export function cloudPut(kind, e) {
  const { synced, buffer, ...rest } = e;
  return fs.setDoc(ref(kind, e.name), { ...rest, buffer: fs.Bytes.fromUint8Array(new Uint8Array(buffer)) });
}
export const cloudDelete = (kind, name) => fs.deleteDoc(ref(kind, name));
export async function cloudAll(kind) {
  // from the server, never the offline cache: an empty answer while offline would look like everything was deleted
  const snap = await fs.getDocsFromServer(fs.collection(store, 'users', uid, kind));
  return snap.docs.map(d => {
    const e = d.data(), b = e.buffer.toUint8Array();
    return { ...e, buffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  });
}

// What to do so this device and the account hold the same entries. A local entry marked synced but missing from
// the account was deleted on another device (or belongs to whoever was signed in here before), so it goes;
// one never synced goes up. For entries on both sides the account's copy wins, except a higher best score here.
export function syncPlan(local, cloud) {
  const keep = new Map(cloud.map(c => [c.name, c])), up = [], gone = [];
  for (const e of local) {
    const c = keep.get(e.name);
    if (!c) { if (e.synced) gone.push(e.name); else { up.push(e); keep.set(e.name, e); } }
    else if (e.best > (c.best ?? -1)) { c.best = e.best; up.push(c); }
  }
  return { up, gone, keep: [...keep.values()] };
}
