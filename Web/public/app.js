// app.js — auth, hash router and the three screens: Home (groups), Group (lists), List (tasks).

import {
    GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut,
    setPersistence, browserLocalPersistence, getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import * as S from './store.js';
import {
    h, icon, linkNodes, showSheet, menuSheet, menuItem, promptSheet, confirmSheet, toast,
    GROUP_ICONS, TONES
} from './ui.js';

const auth = S.auth;
const provider = new GoogleAuthProvider();
const appEl = document.getElementById('app');

/* ============================================================
   Small shared helpers
   ============================================================ */

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const GOOGLE_G = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

let navCount = 0;
function back(fallback) {
    if (navCount > 0) history.back();
    else location.hash = '#/' + fallback;
}

function backButton(fallback) {
    return h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Back', onclick: () => back(fallback) }, icon('back'));
}

function makeTabs(options, onChange) {
    let current = options[0][0];
    const sync = () => el.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === current)));
    const el = h('div', { class: 'tabs', role: 'tablist' }, options.map(([value, label]) =>
        h('button', {
            type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(value === current), dataset: { v: value },
            onclick: () => { current = value; sync(); onChange(value); }
        }, label)));
    return el;
}

// replaceChildren() turns null into the text "null", so drop empty children first.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));

const empty = (title, text) => h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, title), text && h('p', { class: 'empty-text' }, text));
const skeletons = (n, cls = 'skel-card') => h('div', { class: 'skel-wrap' }, Array.from({ length: n }, () => h('div', { class: 'skel ' + cls })));

// Circular progress used on list rows.
function ring(pct, done) {
    const C = 2 * Math.PI * 15;
    const wrap = h('span', { class: 'ring' + (done ? ' done' : '') });
    wrap.innerHTML = `<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="ring-track" cx="18" cy="18" r="15"/><circle class="ring-bar" cx="18" cy="18" r="15" stroke-dasharray="${((done ? 1 : pct) * C).toFixed(1)} ${C.toFixed(1)}"/></svg>`;
    if (done) wrap.append(icon('check'));
    return wrap;
}

/* ============================================================
   Actions shared by several screens
   ============================================================ */

// Icon, colour and name picker for a group. Resolves to { name, icon, tone } or null.
async function groupSheet(group = null) {
    let selIcon = group?.icon || 'folder';
    let selTone = group?.tone || 'violet';

    const iconButtons = GROUP_ICONS.map(name => h('button', {
        type: 'button', class: 'pick', role: 'radio', 'aria-label': name, 'aria-checked': String(name === selIcon), dataset: { v: name },
        onclick: () => { selIcon = name; sync(); }
    }, icon(name)));
    const toneButtons = TONES.map(name => h('button', {
        type: 'button', class: `swatch tone-${name}`, role: 'radio', 'aria-label': name, 'aria-checked': String(name === selTone), dataset: { v: name },
        onclick: () => { selTone = name; sync(); }
    }));
    function sync() {
        iconButtons.forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === selIcon)));
        toneButtons.forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === selTone)));
        preview.className = `pick-preview tone-${selTone}`;
        preview.replaceChildren(icon(selIcon));
    }
    const preview = h('span', { class: `pick-preview tone-${selTone}` }, icon(selIcon));
    const el = h('div', { class: 'picker' },
        h('div', { class: 'picker-head' }, preview, h('span', { class: 'label' }, 'Icon and color')),
        h('div', { class: 'pick-grid', role: 'radiogroup', 'aria-label': 'Icon' }, iconButtons),
        h('div', { class: 'swatch-row', role: 'radiogroup', 'aria-label': 'Color' }, toneButtons));

    const res = await promptSheet({
        title: group ? 'Edit group' : 'New group', label: 'Name', value: group?.name || '',
        placeholder: 'Work, Home, Trips…', submit: group ? 'Save' : 'Create group',
        extra: { el, read: () => ({ icon: selIcon, tone: selTone }) }
    });
    return res ? { name: res.value, ...res.extra } : null;
}

async function newGroup() {
    const r = await groupSheet();
    if (r) return S.createGroup(r);
    return null;
}

// Create a list, optionally pre-selecting a group, then open it.
async function newList(defaultGroupId = null) {
    const groups = S.sortGroups(S.state.groups);
    let select = null;
    const extra = groups.length ? {
        el: h('div', { class: 'field-block' },
            h('label', { class: 'label', for: 'sheet-group' }, 'Group'),
            select = h('select', { id: 'sheet-group', class: 'field' },
                h('option', { value: '' }, 'No group'),
                groups.map(g => h('option', { value: g.id, selected: g.id === defaultGroupId }, g.name)))),
        read: () => select.value || null
    } : null;

    const res = await promptSheet({
        title: 'New list', label: 'Name', placeholder: 'Groceries, Lisbon trip…',
        submit: 'Create list', extra
    });
    if (!res) return;
    const id = S.createList(res.value, res.extra || null);
    location.hash = '#/l/' + id;
}

async function renameList(list) {
    const res = await promptSheet({ title: 'Rename list', label: 'Name', value: list.name, submit: 'Save' });
    if (res && res.value !== list.name) S.renameList(list.id, res.value);
}

async function removeList(list, afterDelete) {
    const shared = list.uid.length > 1;
    const ok = await confirmSheet({
        title: shared ? 'Remove this list?' : 'Delete this list?',
        message: shared
            ? 'It disappears from your lists. The other people it is shared with keep it.'
            : `“${list.name}” and all of its tasks will be deleted for good.`,
        confirm: shared ? 'Remove' : 'Delete list', danger: true
    });
    if (!ok) return;
    try {
        await S.deleteList(list);
        toast(shared ? 'List removed' : 'List deleted');
        afterDelete?.();
    } catch (e) {
        console.error(e);
        toast('Could not delete the list. Try again.');
    }
}

function moveSheet(list) {
    const current = S.groupOfList(list.id);
    menuSheet({
        title: 'Move to group',
        items: [
            { label: 'No group', icon: 'inbox', check: !current, onSelect: () => S.moveList(list.id, null) },
            ...S.sortGroups(S.state.groups).map(g => ({
                label: g.name, icon: g.icon, check: current?.id === g.id, onSelect: () => S.moveList(list.id, g.id)
            })),
            {
                label: 'New group…', icon: 'folder-plus',
                onSelect: async () => { const id = await newGroup(); if (id) S.moveList(list.id, id); }
            }
        ]
    });
}

function listMenu(list, { afterDelete } = {}) {
    const shared = list.uid.length > 1;
    menuSheet({
        title: list.name,
        items: [
            { label: 'Rename', icon: 'edit', onSelect: () => renameList(list) },
            { label: 'Move to group', icon: 'folder', onSelect: () => moveSheet(list) },
            { label: shared ? 'Remove from my lists' : 'Delete list', icon: 'trash', danger: true, onSelect: () => removeList(list, afterDelete) }
        ]
    });
}

async function deleteGroupFlow(group, afterDelete) {
    const ok = await confirmSheet({
        title: 'Delete this group?',
        message: `Only the group “${group.name}” is deleted. Its lists stay in All lists.`,
        confirm: 'Delete group', danger: true
    });
    if (!ok) return;
    S.deleteGroup(group.id);
    toast('Group deleted');
    afterDelete?.();
}

function listRow(list, { groupName = null, onMore } = {}) {
    const items = S.state.items.get(list.id);
    const total = items ? items.length : null;
    const doneN = items ? items.filter(i => i.done).length : 0;
    const pct = total ? doneN / total : 0;
    const bits = [];
    if (total != null) bits.push(total ? `${doneN}/${total} done` : 'No tasks');
    if (groupName) bits.push(groupName);
    if (!bits.length && list.done) bits.push('Done');

    return h('div', { class: 'row' },
        h('a', { class: 'row-link', href: '#/l/' + list.id },
            ring(pct, list.done),
            h('span', { class: 'row-main' },
                h('span', { class: 'row-title' + (list.done ? ' is-done' : '') }, list.name),
                bits.length ? h('span', { class: 'row-sub' }, bits.join(' · ')) : null)),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Options for ${list.name}`, onclick: () => onMore(list) }, icon('more')));
}

/* ============================================================
   Home: greeting, stats, groups grid
   ============================================================ */

function groupCard({ href, ic, name, count, tone }) {
    return h('a', { class: `gcard tone-${tone}`, href },
        h('span', { class: 'gcard-icon' }, icon(ic)),
        h('span', { class: 'gcard-name' }, name),
        h('span', { class: 'gcard-count' }, plural(count, 'list')));
}

function homeView() {
    document.title = 'Todoer';
    let term = '';
    const now = new Date();
    const first = (auth.currentUser?.displayName || '').split(' ')[0];

    const statsEl = h('div', { class: 'stats' });
    const bodyEl = h('div', { class: 'home-body' });
    const search = h('input', {
        id: 'search', class: 'search-input', type: 'search', placeholder: 'Search lists and groups',
        autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search'
    });
    search.addEventListener('input', () => { term = search.value.trim().toLowerCase(); update(); });

    const fab = h('button', {
        class: 'fab', type: 'button', 'aria-label': 'Add a list or group',
        onclick: () => menuSheet({
            title: 'Add',
            items: [
                { label: 'New list', icon: 'list', onSelect: () => newList() },
                { label: 'New group', icon: 'folder-plus', onSelect: () => newGroup() }
            ]
        })
    }, icon('plus'));

    const el = h('div', { class: 'screen' },
        h('header', { class: 'home-bar' },
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Account and settings', onclick: openAccount }, icon('menu'))),
        h('div', { class: 'hello' },
            h('p', { class: 'hello-light' }, 'Hello'),
            h('h1', { class: 'hello-name' }, first || 'there'),
            h('p', { class: 'hello-date' },
                h('strong', {}, now.toLocaleDateString(undefined, { weekday: 'long' })), ', ',
                now.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))),
        statsEl,
        h('label', { class: 'searchbox' }, icon('search'), search),
        bodyEl,
        fab);

    const stat = (n, a, b) => h('div', { class: 'stat' },
        h('span', { class: 'stat-n' }, String(n)),
        h('span', { class: 'stat-l' }, a, h('br'), b));

    function update() {
        const { lists, groups, ready } = S.state;
        const open = lists.filter(l => !l.done).length;
        fill(statsEl, stat(open, 'Open', 'lists'), stat(lists.length - open, 'Done', 'lists'));

        if (!ready.lists || !ready.groups) { fill(bodyEl, skeletons(4)); return; }

        if (term) {
            const gm = S.sortGroups(groups.filter(g => g.name.toLowerCase().includes(term)));
            const lm = S.sortLists(lists.filter(l => l.name.toLowerCase().includes(term)));
            if (!gm.length && !lm.length) { fill(bodyEl, empty(`No results for “${search.value.trim()}”`)); return; }
            fill(bodyEl, 
                gm.length ? h('section', {}, h('h2', { class: 'section-label' }, 'Groups'),
                    h('div', { class: 'grid' }, gm.map(g => groupCard({ href: '#/g/' + g.id, ic: g.icon, name: g.name, count: S.listsOf(g.id).length, tone: g.tone })))) : null,
                lm.length ? h('section', {}, h('h2', { class: 'section-label' }, 'Lists'),
                    h('div', { class: 'card-list' }, lm.map(l => listRow(l, { groupName: S.groupOfList(l.id)?.name, onMore: listMenu })))) : null);
            return;
        }

        const other = S.listsOf('other');
        const cards = [
            groupCard({ href: '#/all', ic: 'layers', name: 'All lists', count: lists.length, tone: 'ink' }),
            ...S.sortGroups(groups).map(g => groupCard({ href: '#/g/' + g.id, ic: g.icon, name: g.name, count: S.listsOf(g.id).length, tone: g.tone })),
            groups.length && other.length ? groupCard({ href: '#/other', ic: 'inbox', name: 'Other', count: other.length, tone: 'ink' }) : null,
            h('button', { class: 'gcard gcard-new', type: 'button', onclick: () => newGroup() },
                h('span', { class: 'gcard-icon' }, icon('plus')),
                h('span', { class: 'gcard-name' }, 'New group'),
                h('span', { class: 'gcard-count' }, 'Collect lists'))
        ];
        fill(bodyEl, 
            h('h2', { class: 'section-label' }, 'Groups'),
            h('div', { class: 'grid' }, cards),
            lists.length === 0 ? empty('No lists yet', 'Tap the + button to create your first list.') : null);
    }

    return { el, update };
}

/* ============================================================
   Group: the lists inside a group (or All / Other)
   ============================================================ */

function groupView(scope) {
    let filter = 'all';
    const watchers = new Map();
    const isReal = scope !== 'all' && scope !== 'other';
    const getGroup = () => isReal ? S.state.groups.find(g => g.id === scope) : null;

    const titleEl = h('h1', { class: 'bar-title' });
    const subEl = h('p', { class: 'bar-sub' });
    const moreBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Group options', hidden: !isReal, onclick: () => {
        const g = getGroup();
        if (!g) return;
        menuSheet({
            title: g.name,
            items: [
                { label: 'Edit group', icon: 'edit', onSelect: async () => { const r = await groupSheet(g); if (r) S.updateGroup(g.id, r); } },
                { label: 'Delete group', icon: 'trash', danger: true, onSelect: () => deleteGroupFlow(g, () => back('')) }
            ]
        });
    } }, icon('more'));
    const listEl = h('div', { class: 'group-body' });
    const tabs = makeTabs([['all', 'All'], ['todo', 'To do'], ['done', 'Done']], (v) => { filter = v; update(); });

    const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'New list', onclick: () => newList(isReal ? scope : null) }, icon('plus'));

    const el = h('div', { class: 'screen' },
        h('header', { class: 'topbar' },
            backButton(''),
            h('div', { class: 'bar-center' }, titleEl, subEl),
            moreBtn),
        tabs, listEl, fab);

    function syncWatchers(ids) {
        const want = new Set(ids);
        want.forEach(id => { if (!watchers.has(id)) watchers.set(id, S.watchItems(id)); });
        [...watchers.keys()].forEach(id => { if (!want.has(id)) { watchers.get(id)(); watchers.delete(id); } });
    }

    function update() {
        const group = getGroup();
        if (isReal && S.state.ready.groups && !group) {
            titleEl.textContent = 'Group not found';
            subEl.textContent = '';
            syncWatchers([]);
            fill(listEl, empty('This group does not exist anymore.', 'Go back to see your groups.'));
            return;
        }
        const name = group ? group.name : scope === 'all' ? 'All lists' : 'Other';
        titleEl.textContent = name;
        document.title = `${name} · Todoer`;

        const all = S.sortLists(S.listsOf(scope));
        subEl.textContent = plural(all.length, 'list');
        syncWatchers(all.map(l => l.id));

        if (!S.state.ready.lists) { fill(listEl, skeletons(3, 'skel-row')); return; }

        const shown = all.filter(l => filter === 'all' || (filter === 'done' ? l.done : !l.done));
        if (!shown.length) {
            fill(listEl, all.length
                ? empty(filter === 'done' ? 'Nothing is done yet' : 'Everything here is done')
                : empty('No lists here yet', 'Tap the + button to add one.'));
            return;
        }
        fill(listEl, h('div', { class: 'card-list' }, shown.map(l =>
            listRow(l, { groupName: scope === 'all' ? S.groupOfList(l.id)?.name : null, onMore: listMenu }))));
    }

    return { el, update, destroy: () => { watchers.forEach(release => release()); watchers.clear(); } };
}

/* ============================================================
   List: tasks, filters and the quick-add bar
   ============================================================ */

function editItem(listId, item) {
    const input = h('textarea', { id: 'edit-task', class: 'field field-multi', rows: 1, maxlength: 1000, autocomplete: 'off', enterkeyhint: 'done' });
    input.value = item.name;
    const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    const form = h('form', {
        class: 'sheet-form',
        onsubmit: (e) => {
            e.preventDefault();
            const v = input.value.trim();
            if (!v) { input.focus(); return; }
            if (v !== item.name) S.renameItem(listId, item.id, v);
            close();
        }
    },
        h('label', { class: 'label', for: 'edit-task' }, 'Task'),
        input,
        h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save'),
        h('button', {
            class: 'btn btn-danger', type: 'button',
            onclick: () => {
                close();
                S.deleteItem(listId, item);
                toast('Task deleted', { action: { label: 'Undo', onClick: () => S.restoreItem(listId, item) } });
            }
        }, 'Delete task'));
    const close = showSheet({ title: 'Edit task', content: form });
    input.focus({ preventScroll: true });
    input.select();
    grow();
}

function itemRow(listId, item) {
    const check = h('button', {
        type: 'button', class: 'check' + (item.done ? ' on' : ''), role: 'checkbox', 'aria-checked': String(item.done),
        'aria-label': `${item.name}: mark as ${item.done ? 'to do' : 'done'}`,
        onclick: () => S.toggleItem(listId, item.id, !item.done)
    }, h('span', { class: 'check-box' }, icon('check')));

    const text = h('div', {
        class: 'item-text' + (item.done ? ' is-done' : ''), tabindex: '0',
        onclick: (e) => { if (!e.target.closest('a')) editItem(listId, item); },
        onkeydown: (e) => { if (e.key === 'Enter' && !e.target.closest('a')) editItem(listId, item); }
    }, linkNodes(item.name));

    return h('li', { class: 'item' }, check, text);
}

function listView(id) {
    let filter = 'all';
    const release = S.watchItems(id);
    const getList = () => S.state.lists.find(l => l.id === id);

    const titleEl = h('h1', { class: 'bar-title' });
    const subEl = h('p', { class: 'bar-sub' });
    const moreBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'List options', onclick: () => {
        const l = getList();
        if (l) listMenu(l, { afterDelete: () => back('all') });
    } }, icon('more'));
    const summaryEl = h('div', { class: 'summary' });
    const itemsEl = h('div', { class: 'items' });
    const tabs = makeTabs([['all', 'All'], ['todo', 'To do'], ['done', 'Done']], (v) => { filter = v; update(); });

    const input = h('textarea', {
        id: 'composer-input', class: 'composer-input', rows: 1, placeholder: 'Add a task…',
        autocomplete: 'off', enterkeyhint: 'send', maxlength: 1000, 'aria-label': 'New task'
    });
    const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); } });
    const composer = h('form', {
        class: 'composer',
        onsubmit: (e) => {
            e.preventDefault();
            const v = input.value.trim();
            if (!v) { input.focus(); return; }
            S.addItem(id, v);
            input.value = '';
            grow();
            input.focus();                       // keep the keyboard up for the next task
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    },
        h('div', { class: 'composer-inner' },
            input,
            h('button', { class: 'send', type: 'submit', 'aria-label': 'Add task' }, icon('send'))));

    const el = h('div', { class: 'screen has-composer' },
        h('header', { class: 'topbar' },
            backButton('all'),
            h('div', { class: 'bar-center' }, titleEl, subEl),
            moreBtn),
        summaryEl, tabs, itemsEl, composer);

    function update() {
        const list = getList();
        if (!list) {
            if (S.state.ready.lists) {
                titleEl.textContent = 'List not found';
                subEl.textContent = '';
                fill(summaryEl);
                fill(itemsEl, empty('This list is not available anymore.', 'It may have been deleted.'));
                composer.hidden = true;
            }
            return;
        }
        composer.hidden = false;
        titleEl.textContent = list.name;
        document.title = `${list.name} · Todoer`;
        const group = S.groupOfList(id);
        subEl.textContent = group ? group.name : 'No group';

        const items = S.state.items.get(id);
        if (!items) { fill(itemsEl, skeletons(4, 'skel-row')); return; }

        const sorted = S.sortItems(items);
        const total = sorted.length;
        const doneN = sorted.filter(i => i.done).length;

        fill(summaryEl, 
            h('div', { class: 'summary-text' },
                h('span', { class: 'summary-n' }, total ? `${doneN} of ${total}` : 'No tasks'),
                total ? h('span', { class: 'summary-l' }, ' done') : null),
            h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(doneN) },
                h('div', { class: 'bar-fill', style: `width:${total ? Math.round(doneN / total * 100) : 0}%` })));

        const shown = sorted.filter(i => filter === 'all' || (filter === 'done' ? i.done : !i.done));
        if (!shown.length) {
            fill(itemsEl, total
                ? empty(filter === 'done' ? 'Nothing is done yet' : 'All done', filter === 'done' ? 'Tick a task to see it here.' : 'Add another task below.')
                : empty('This list is empty', 'Type a task below and press enter.'));
            return;
        }
        fill(itemsEl, 
            filter === 'done' && doneN ? h('div', { class: 'items-tools' },
                h('button', {
                    type: 'button', class: 'link-btn',
                    onclick: async () => {
                        const ok = await confirmSheet({ title: 'Clear done tasks?', message: `${plural(doneN, 'task')} will be deleted.`, confirm: 'Clear', danger: true });
                        if (ok) S.clearDone(id);
                    }
                }, 'Clear done')) : null,
            h('ul', { class: 'item-list' }, shown.map(i => itemRow(id, i))));
    }

    return { el, update, destroy: release };
}

/* ============================================================
   Account sheet + Excel export
   ============================================================ */

function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.sheetjs.com/xlsx-0.20.1/package/dist/xlsx.full.min.js';
        s.onload = () => resolve(window.XLSX);
        s.onerror = () => reject(new Error('Could not load the export library.'));
        document.head.append(s);
    });
}

async function exportExcel() {
    toast('Preparing your export…', { ms: 8000 });
    try {
        const XLSX = await loadXLSX();
        const wb = XLSX.utils.book_new();
        const used = new Set();
        const sheetName = (raw) => {
            const base = (raw || 'List').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 28) || 'List';
            let name = base, n = 2;
            while (used.has(name.toLowerCase())) name = `${base} ${n++}`;
            used.add(name.toLowerCase());
            return name;
        };
        const lists = S.sortLists(S.state.lists);

        const overview = lists.map(l => ({ List: l.name, Group: S.groupOfList(l.id)?.name || '', Status: l.done ? 'Done' : 'Open' }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(overview), sheetName('Overview'));

        for (const list of lists) {
            const rows = S.sortItems(await S.fetchItems(list.id)).map(i => ({ Task: i.name, Status: i.done ? 'Done' : 'Pending' }));
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheetName(list.name));
        }
        XLSX.writeFile(wb, 'Todoer_Export.xlsx');
        toast('Export ready');
    } catch (e) {
        console.error(e);
        toast('Export failed. Check your connection and try again.');
    }
}

function openAccount() {
    const u = auth.currentUser;
    if (!u) return;
    const close = showSheet({
        title: 'Account',
        content: h('div', { class: 'account' },
            h('div', { class: 'account-id' },
                u.photoURL
                    ? h('img', { class: 'avatar', src: u.photoURL, alt: '', referrerpolicy: 'no-referrer' })
                    : h('span', { class: 'avatar avatar-fallback' }, (u.displayName || u.email || '?')[0].toUpperCase()),
                h('div', { class: 'account-text' },
                    h('p', { class: 'account-name' }, u.displayName || 'Signed in'),
                    h('p', { class: 'account-mail' }, u.email || ''))),
            h('div', { class: 'menu' },
                menuItem({ label: 'Export to Excel', icon: 'download', onClick: () => { close(); exportExcel(); } }),
                menuItem({ label: 'Sign out', icon: 'logout', danger: true, onClick: () => { close(); signOut(auth); } })))
    });
}

/* ============================================================
   Login
   ============================================================ */

function loginView() {
    document.title = 'Todoer';
    const error = h('p', { class: 'login-error', role: 'alert', hidden: true });
    const label = h('span', {}, 'Continue with Google');
    const btn = h('button', { class: 'google-btn', type: 'button' }, h('span', { class: 'google-g', html: GOOGLE_G }), label);

    btn.addEventListener('click', async () => {
        error.hidden = true;
        btn.disabled = true;
        label.textContent = 'Connecting…';
        try {
            await signInWithPopup(auth, provider);
        } catch (e) {
            console.error('Auth error:', e.code, e.message);
            btn.disabled = false;
            label.textContent = 'Continue with Google';
            if (e.code === 'auth/popup-blocked') {
                label.textContent = 'Redirecting…';
                btn.disabled = true;
                signInWithRedirect(auth, provider);
                return;
            }
            if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
            error.textContent = e.code === 'auth/unauthorized-domain'
                ? 'This domain is not authorized in the Firebase console.'
                : 'Sign in failed. Please try again.';
            error.hidden = false;
        }
    });

    const el = h('div', { class: 'screen login' },
        h('div', { class: 'login-hero' },
            h('p', { class: 'hello-light' }, 'Welcome to'),
            h('h1', { class: 'hello-name' }, 'Todoer'),
            h('p', { class: 'login-lede' }, 'Your lists, grouped the way you think about them.')),
        h('div', { class: 'login-actions' }, btn, error));
    return { el, update() {} };
}

/* ============================================================
   Router + boot
   ============================================================ */

let currentView = null;

function setView(view) {
    currentView?.destroy?.();
    currentView = view;
    appEl.replaceChildren(view.el);
    window.scrollTo(0, 0);
    view.update();
}

function route() {
    if (!S.state.uid) return;
    const [kind, id] = location.hash.replace(/^#\/?/, '').split('/');
    if (kind === 'l' && id) setView(listView(id));
    else if (kind === 'g' && id) setView(groupView(id));
    else if (kind === 'all' || kind === 'other') setView(groupView(kind));
    else setView(homeView());
}

window.addEventListener('hashchange', () => { navCount++; route(); });

let frame = 0;
S.subscribe(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; currentView?.update?.(); });
});

S.setErrorHandler((e) => {
    console.error(e);
    toast(e?.code === 'permission-denied'
        ? 'You do not have permission to do that.'
        : 'Something went wrong. Your last change may not have been saved.');
});

// Keep bottom bars above the on-screen keyboard (iOS and Android).
if (window.visualViewport) {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const sync = () => {
        const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        root.style.setProperty('--kb', kb + 'px');
        root.classList.toggle('kb-open', kb > 80);
    };
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
}

(async function init() {
    try {
        await setPersistence(auth, browserLocalPersistence);
        await getRedirectResult(auth);
    } catch (e) {
        console.error('Initialization error:', e);
    }
})();

onAuthStateChanged(auth, (user) => {
    if (user) {
        S.startSync(user.uid);
        route();
    } else {
        S.stopSync();
        setView(loginView());
    }
});
