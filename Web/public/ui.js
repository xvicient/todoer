// ui.js — DOM helper, icons, bottom sheets and toasts. No dependency on Firebase.

/* ---------- tiny DOM builder (text is always inserted as text nodes, never as HTML) ---------- */

export function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
        if (kid == null || kid === false) continue;
        el.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return el;
}

// Turns http(s) links in user text into real anchors, safely.
export function linkNodes(text) {
    const out = [];
    const re = /https?:\/\/[^\s<>"]+/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
        if (m.index > last) out.push(text.slice(last, m.index));
        let url = m[0];
        const trail = url.match(/[.,;:!?)]+$/)?.[0] || '';
        if (trail) url = url.slice(0, -trail.length);
        out.push(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url));
        if (trail) out.push(trail);
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
}

/* ---------- icons (24px stroke set) ---------- */

const PATHS = {
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    'folder-plus': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    plane: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    back: '<polyline points="15 18 9 12 15 6"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    menu: '<line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="16" x2="14" y2="16"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    send: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>'
};

// Icons a group can use.
export const GROUP_ICONS = ['folder', 'briefcase', 'user', 'home', 'cart', 'book', 'heart', 'star', 'plane', 'dollar', 'gift'];
export const TONES = ['violet', 'coral', 'green', 'blue', 'amber', 'pink', 'teal'];

export function icon(name) {
    const span = document.createElement('span');
    span.className = 'ico';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || PATHS.folder}</svg>`;
    return span;
}

/* ---------- bottom sheets ---------- */

let active = null;

// Opens a bottom sheet and returns its close() function.
export function showSheet({ title, content, onClose }) {
    if (active) active.close(true);

    const root = document.getElementById('sheet-root');
    const opener = document.activeElement;
    let closed = false;

    const grab = h('div', { class: 'sheet-grab' }, h('div', { class: 'sheet-handle' }));
    const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
        grab, title && h('h2', { class: 'sheet-title' }, title), content);
    const backdrop = h('div', { class: 'sheet-backdrop', onclick: () => close() });
    const layer = h('div', { class: 'sheet-layer' }, backdrop, panel);

    const onKey = (e) => { if (e.key === 'Escape') close(); };

    function close(immediate = false) {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey);
        layer.classList.remove('open');
        if (active === handle) active = null;
        if (!root.querySelector('.sheet-layer.open')) document.documentElement.classList.remove('sheet-open');
        if (immediate) layer.remove();
        else setTimeout(() => layer.remove(), 320);
        if (opener && opener.isConnected && opener.matches?.('button, a')) opener.focus({ preventScroll: true });
        onClose?.();
    }
    const handle = { close };
    active = handle;

    // Drag the handle down to dismiss.
    let startY = null, dy = 0;
    grab.addEventListener('pointerdown', (e) => {
        startY = e.clientY; dy = 0;
        grab.setPointerCapture(e.pointerId);
        panel.style.transition = 'none';
    });
    grab.addEventListener('pointermove', (e) => {
        if (startY == null) return;
        dy = Math.max(0, e.clientY - startY);
        panel.style.transform = `translateY(${dy}px)`;
    });
    const endDrag = () => {
        if (startY == null) return;
        const dismiss = dy > 90;
        startY = null; dy = 0;
        panel.style.transition = '';
        panel.style.transform = dismiss ? 'translateY(100%)' : '';
        if (dismiss) close();
    };
    grab.addEventListener('pointerup', endDrag);
    grab.addEventListener('pointercancel', endDrag);

    document.addEventListener('keydown', onKey);
    root.append(layer);
    document.documentElement.classList.add('sheet-open');
    requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('open')));

    return close;
}

export function menuItem({ label, icon: ic, danger, check, onClick }) {
    return h('button', { type: 'button', class: 'menu-item' + (danger ? ' danger' : ''), onclick: onClick },
        ic && icon(ic),
        h('span', { class: 'menu-label' }, label),
        check && icon('check'));
}

export function menuSheet({ title, items }) {
    const close = showSheet({
        title,
        content: h('div', { class: 'menu' }, items.filter(Boolean).map(it =>
            menuItem({ ...it, onClick: () => { close(); it.onSelect?.(); } })))
    });
}

// Resolves to { value, extra } or null when dismissed.
export function promptSheet({ title, label, value = '', placeholder = '', submit = 'Save', extra = null, maxlength = 120 }) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (v) => { if (!settled) { settled = true; resolve(v); } };

        const input = h('input', {
            id: 'sheet-input', class: 'field', type: 'text', value, placeholder, maxlength,
            autocomplete: 'off', enterkeyhint: 'done'
        });
        const form = h('form', {
            class: 'sheet-form',
            onsubmit: (e) => {
                e.preventDefault();
                const v = input.value.trim();
                if (!v) { input.focus(); return; }
                finish({ value: v, extra: extra ? extra.read() : null });
                close();
            }
        },
            label && h('label', { class: 'label', for: 'sheet-input' }, label),
            input,
            extra && extra.el,
            h('button', { class: 'btn btn-primary', type: 'submit' }, submit));

        const close = showSheet({ title, content: form, onClose: () => finish(null) });
        // Focus in the same tick as the tap so mobile browsers open the keyboard.
        input.focus({ preventScroll: true });
        if (value) input.select();
    });
}

export function confirmSheet({ title, message, confirm = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
        const content = h('div', { class: 'sheet-form' },
            message && h('p', { class: 'sheet-message' }, message),
            h('button', { type: 'button', class: 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary'), onclick: () => { finish(true); close(); } }, confirm),
            h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => close() }, 'Cancel'));
        const close = showSheet({ title, content, onClose: () => finish(false) });
    });
}

/* ---------- toast ---------- */

let toastTimer = 0;
export function toast(message, { action, ms = 4500 } = {}) {
    const root = document.getElementById('toast-root');
    root.replaceChildren();
    const t = h('div', { class: 'toast', role: 'status' },
        h('span', { class: 'toast-msg' }, message),
        action && h('button', { type: 'button', class: 'toast-action', onclick: () => { action.onClick(); dismiss(); } }, action.label));
    root.append(t);
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(dismiss, ms);
    function dismiss() {
        t.classList.remove('show');
        setTimeout(() => t.remove(), 220);
    }
}
