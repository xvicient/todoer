// store.js — Firebase init, live data (Firestore snapshots) and every write the UI can make.
//
// Data contract (shared with the iOS app, do not rename or remove fields):
//   lists/{id}            { name, done, uid[], index }
//   lists/{id}/items/{id} { name, done, index }
//   groups/{id}           { name, icon, tone, uid[], listIds[], index }   <- new, web only for now
//
// Groups live in their own collection on purpose: iOS rewrites whole list documents
// in some flows (importList uses setData), which would drop any extra field on a list.
// Keeping the list -> group link inside the group document leaves lists untouched.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
    collection, query, where, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, doc,
    writeBatch, getDocs, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { firebaseConfig } from './config.js';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let db;
try {
    // Offline cache: the app opens instantly and keeps working without signal.
    db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
} catch (e) {
    db = getFirestore(app);
}

/* ---------- state + change notification ---------- */

export const state = {
    uid: null,
    lists: [],
    groups: [],
    items: new Map(),            // listId -> normalized items (only lists being watched)
    ready: { lists: false, groups: false }
};

const subscribers = new Set();
export function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }
const emit = () => subscribers.forEach(fn => fn());

let errorHandler = (e) => console.error(e);
export function setErrorHandler(fn) { errorHandler = fn; }
const fire = (promise) => { promise.catch(e => errorHandler(e)); return promise; };

/* ---------- normalizers (tolerate documents written by older web versions) ---------- */

const stamp = (d) => -(d.timestamp?.toMillis?.() ?? 0);

function normList(d) {
    const x = d.data();
    return {
        id: d.id,
        name: (x.name ?? '').toString() || 'Untitled',
        done: x.done === true,
        index: typeof x.index === 'number' ? x.index : stamp(x),
        uid: Array.isArray(x.uid) ? x.uid : []
    };
}

function normItem(d) {
    const x = d.data();
    return {
        id: d.id,
        name: (x.name ?? x.text ?? 'Task').toString(),
        done: x.done === true,
        index: typeof x.index === 'number' ? x.index : stamp(x)
    };
}

function normGroup(d) {
    const x = d.data();
    return {
        id: d.id,
        name: (x.name ?? '').toString() || 'Group',
        icon: x.icon || 'folder',
        tone: x.tone || 'violet',
        listIds: Array.isArray(x.listIds) ? x.listIds : [],
        index: typeof x.index === 'number' ? x.index : 0
    };
}

/* ---------- sorting ---------- */

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

// Open lists first, then iOS manual order (index ascending), then name.
export const sortLists = (arr) =>
    [...arr].sort((a, b) => (Number(a.done) - Number(b.done)) || (a.index - b.index) || byName(a, b));

export const sortItems = (arr) =>
    [...arr].sort((a, b) => (Number(a.done) - Number(b.done)) || (a.index - b.index) || byName(a, b));

export const sortGroups = (arr) =>
    [...arr].sort((a, b) => (a.index - b.index) || byName(a, b));

/* ---------- selectors ---------- */

export const groupOfList = (listId) => state.groups.find(g => g.listIds.includes(listId)) || null;

// scope: 'all' | 'other' (no group) | a group id
export function listsOf(scope) {
    if (scope === 'all') return state.lists;
    if (scope === 'other') {
        const grouped = new Set(state.groups.flatMap(g => g.listIds));
        return state.lists.filter(l => !grouped.has(l.id));
    }
    const g = state.groups.find(x => x.id === scope);
    if (!g) return [];
    const ids = new Set(g.listIds);
    return state.lists.filter(l => ids.has(l.id));
}

/* ---------- sync lifecycle ---------- */

let unsubs = [];
const watchers = new Map();      // listId -> { refs, unsub }

export function startSync(uid) {
    stopSync();
    state.uid = uid;

    unsubs.push(onSnapshot(
        query(collection(db, 'lists'), where('uid', 'array-contains', uid)),
        (snap) => { state.lists = snap.docs.map(normList); state.ready.lists = true; emit(); },
        (e) => errorHandler(e)
    ));

    unsubs.push(onSnapshot(
        query(collection(db, 'groups'), where('uid', 'array-contains', uid)),
        (snap) => { state.groups = snap.docs.map(normGroup); state.ready.groups = true; emit(); },
        (e) => errorHandler(e)
    ));
}

export function stopSync() {
    unsubs.forEach(fn => fn());
    unsubs = [];
    watchers.forEach(w => w.unsub());
    watchers.clear();
    state.uid = null;
    state.lists = [];
    state.groups = [];
    state.items = new Map();
    state.ready = { lists: false, groups: false };
}

// Live items of one list. Returns a release function. Several views can share one listener.
export function watchItems(listId) {
    let w = watchers.get(listId);
    if (!w) {
        w = { refs: 0 };
        w.unsub = onSnapshot(
            collection(db, 'lists', listId, 'items'),
            (snap) => { state.items.set(listId, snap.docs.map(normItem)); emit(); },
            (e) => errorHandler(e)
        );
        watchers.set(listId, w);
    }
    w.refs++;
    let released = false;
    return () => {
        if (released) return;
        released = true;
        if (--w.refs === 0) { w.unsub(); watchers.delete(listId); }
    };
}

/* ---------- lists ---------- */

export function createList(name, groupId = null) {
    const batch = writeBatch(db);
    const ref = doc(collection(db, 'lists'));
    // Same shape iOS writes, so the list also shows up on the phone app.
    batch.set(ref, { name, done: false, uid: [state.uid], index: -Date.now() });
    if (groupId) batch.update(doc(db, 'groups', groupId), { listIds: arrayUnion(ref.id) });
    fire(batch.commit());
    return ref.id;
}

export const renameList = (listId, name) => fire(updateDoc(doc(db, 'lists', listId), { name }));

// Shared lists (more than one uid) are only removed for the current user.
export async function deleteList(list) {
    const batch = writeBatch(db);
    if (list.uid.length > 1) {
        batch.update(doc(db, 'lists', list.id), { uid: arrayRemove(state.uid) });
    } else {
        const snap = await getDocs(collection(db, 'lists', list.id, 'items'));
        const refs = snap.docs.map(d => d.ref);
        for (let i = 0; i < refs.length; i += 400) {
            const chunk = writeBatch(db);
            refs.slice(i, i + 400).forEach(r => chunk.delete(r));
            await chunk.commit();
        }
        batch.delete(doc(db, 'lists', list.id));
    }
    state.groups.forEach(g => {
        if (g.listIds.includes(list.id)) batch.update(doc(db, 'groups', g.id), { listIds: arrayRemove(list.id) });
    });
    await batch.commit();
}

// A list belongs to at most one group. groupId null = no group.
export function moveList(listId, groupId) {
    const batch = writeBatch(db);
    state.groups.forEach(g => {
        if (g.id !== groupId && g.listIds.includes(listId)) {
            batch.update(doc(db, 'groups', g.id), { listIds: arrayRemove(listId) });
        }
    });
    if (groupId) {
        const target = state.groups.find(g => g.id === groupId);
        if (!target || !target.listIds.includes(listId)) {
            batch.update(doc(db, 'groups', groupId), { listIds: arrayUnion(listId) });
        }
    }
    return fire(batch.commit());
}

/* ---------- groups ---------- */

export function createGroup({ name, icon, tone }) {
    const ref = doc(collection(db, 'groups'));
    fire(setDoc(ref, { name, icon, tone, uid: [state.uid], listIds: [], index: Date.now() }));
    return ref.id;
}

export const updateGroup = (groupId, { name, icon, tone }) =>
    fire(updateDoc(doc(db, 'groups', groupId), { name, icon, tone }));

// Deleting a group never deletes its lists; they fall back to "Other".
export const deleteGroup = (groupId) => fire(deleteDoc(doc(db, 'groups', groupId)));

/* ---------- items ---------- */

function syncListDone(listId, items) {
    const list = state.lists.find(l => l.id === listId);
    if (!list) return;
    const done = items.length > 0 && items.every(i => i.done);
    if (list.done !== done) fire(updateDoc(doc(db, 'lists', listId), { done }));
}

export function addItem(listId, name) {
    fire(addDoc(collection(db, 'lists', listId, 'items'), { name, done: false, index: -Date.now() }));
    const list = state.lists.find(l => l.id === listId);
    if (list?.done) fire(updateDoc(doc(db, 'lists', listId), { done: false }));
}

export function toggleItem(listId, itemId, done) {
    fire(updateDoc(doc(db, 'lists', listId, 'items', itemId), { done }));
    const next = (state.items.get(listId) || []).map(i => i.id === itemId ? { ...i, done } : i);
    syncListDone(listId, next);
}

export const renameItem = (listId, itemId, name) =>
    fire(updateDoc(doc(db, 'lists', listId, 'items', itemId), { name }));

export function deleteItem(listId, item) {
    fire(deleteDoc(doc(db, 'lists', listId, 'items', item.id)));
    syncListDone(listId, (state.items.get(listId) || []).filter(i => i.id !== item.id));
}

export function restoreItem(listId, item) {
    fire(setDoc(doc(db, 'lists', listId, 'items', item.id), { name: item.name, done: item.done, index: item.index }));
    const items = state.items.get(listId) || [];
    syncListDone(listId, [...items.filter(i => i.id !== item.id), item]);
}

export async function clearDone(listId) {
    const done = (state.items.get(listId) || []).filter(i => i.done);
    for (let i = 0; i < done.length; i += 400) {
        const batch = writeBatch(db);
        done.slice(i, i + 400).forEach(it => batch.delete(doc(db, 'lists', listId, 'items', it.id)));
        await batch.commit();
    }
    const list = state.lists.find(l => l.id === listId);
    const remaining = (state.items.get(listId) || []).filter(i => !i.done);
    if (list && remaining.length === 0 && list.done) fire(updateDoc(doc(db, 'lists', listId), { done: false }));
}

/* ---------- export ---------- */

export async function fetchItems(listId) {
    const snap = await getDocs(collection(db, 'lists', listId, 'items'));
    return snap.docs.map(normItem);
}
