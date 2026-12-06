/**
 * OLNotesBoard – campaign notes as a free board of cards joined by lines
 * (the "Notes" tab of the character sheet).
 *
 * Two parts:
 *  - the model: pure functions on a board { cards: [...], links: [...] }.
 *    They never mutate their input and always return a normalised board, so
 *    whatever is stored on a character is safe to render. Tested under Node by
 *    server/test/notes-board.test.js (hence the module.exports).
 *  - mount(host, options): the UI. It owns its DOM, reports every change
 *    through options.onChange(board) and takes new data through setBoard().
 *
 * card: { id, x, y, w, h, title, text, color, icon }   (world coordinates, px;
 *       icon is a key of ICONS and says what the note is about)
 * link: { id, from, to, fromSide, toSide }       (card ids and the connection
 *       point on each card: 'top' | 'right' | 'bottom' | 'left'; undirected)
 *
 * The position and zoom of the view are per device (localStorage), not part
 * of the board, so panning does not cause saves.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OLNotesBoard = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    // ---- model ----------------------------------------------------------------

    const LIMITS = {
        cards: 150, links: 400,
        title: 120, text: 2000,
        minW: 150, minH: 110, maxW: 640, maxH: 640,
        coord: 20000,
    };
    const DEFAULT_SIZE = { w: 220, h: 150 };
    // Card colours; theme.css maps each to an accent (.note-card--<name>).
    const COLORS = ['plain', 'green', 'red', 'gold', 'purple', 'brown', 'blue'];

    // What a note is about. The key is stored on the card; `icon` is the Font
    // Awesome class it is drawn with. Add new kinds at a fitting place, and do
    // not rename keys: stored cards refer to them.
    const ICONS = [
        { key: 'note', icon: 'fa-sticky-note', label: 'Note' },
        { key: 'info', icon: 'fa-info-circle', label: 'Information' },
        { key: 'important', icon: 'fa-exclamation-circle', label: 'Important' },
        { key: 'question', icon: 'fa-question-circle', label: 'Open question' },
        { key: 'clue', icon: 'fa-search', label: 'Clue' },
        { key: 'secret', icon: 'fa-eye', label: 'Secret' },
        { key: 'rumor', icon: 'fa-comments', label: 'Rumour' },
        { key: 'quest', icon: 'fa-flag', label: 'Quest or goal' },
        { key: 'event', icon: 'fa-calendar-alt', label: 'Event' },
        { key: 'person', icon: 'fa-user', label: 'Person' },
        { key: 'group', icon: 'fa-users', label: 'Group or faction' },
        { key: 'ruler', icon: 'fa-crown', label: 'Ruler or noble' },
        { key: 'ally', icon: 'fa-handshake', label: 'Ally' },
        { key: 'enemy', icon: 'fa-skull', label: 'Enemy or danger' },
        { key: 'monster', icon: 'fa-dragon', label: 'Monster' },
        { key: 'animal', icon: 'fa-paw', label: 'Animal or companion' },
        { key: 'house', icon: 'fa-home', label: 'House or building' },
        { key: 'tavern', icon: 'fa-beer', label: 'Tavern' },
        { key: 'shop', icon: 'fa-store', label: 'Shop or market' },
        { key: 'temple', icon: 'fa-place-of-worship', label: 'Temple' },
        { key: 'city', icon: 'fa-city', label: 'Town or city' },
        { key: 'castle', icon: 'fa-chess-rook', label: 'Castle or fortress' },
        { key: 'dungeon', icon: 'fa-dungeon', label: 'Dungeon' },
        { key: 'region', icon: 'fa-mountain', label: 'Region or landscape' },
        { key: 'map', icon: 'fa-map-marked-alt', label: 'Map or route' },
        { key: 'ship', icon: 'fa-ship', label: 'Ship or journey' },
        { key: 'weapon', icon: 'fa-khanda', label: 'Weapon' },
        { key: 'armor', icon: 'fa-shield-alt', label: 'Armour' },
        { key: 'item', icon: 'fa-box-open', label: 'Item' },
        { key: 'treasure', icon: 'fa-gem', label: 'Treasure' },
        { key: 'money', icon: 'fa-coins', label: 'Money' },
        { key: 'potion', icon: 'fa-flask', label: 'Potion' },
        { key: 'key', icon: 'fa-key', label: 'Key' },
        { key: 'document', icon: 'fa-scroll', label: 'Letter or document' },
        { key: 'lore', icon: 'fa-book', label: 'Lore or book' },
        { key: 'magic', icon: 'fa-hat-wizard', label: 'Magic' },
    ];
    const ICON_KEYS = new Set(ICONS.map((i) => i.key));
    const iconOf = (key) => ICONS.find((i) => i.key === key) || ICONS[0];

    const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
    const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
    const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);

    function newId() {
        return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    }

    // The connection points of a card: the middle of each side.
    const SIDES = ['top', 'right', 'bottom', 'left'];
    function portPoint(card, side) {
        const cx = card.x + card.w / 2, cy = card.y + card.h / 2;
        if (side === 'top') return { x: cx, y: card.y };
        if (side === 'bottom') return { x: cx, y: card.y + card.h };
        if (side === 'left') return { x: card.x, y: cy };
        return { x: card.x + card.w, y: cy };
    }

    // The connection point of a card that is closest to a point.
    function nearestSide(card, x, y) {
        let best = SIDES[0], bestDist = Infinity;
        for (const side of SIDES) {
            const p = portPoint(card, side);
            const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
            if (d < bestDist) { best = side; bestDist = d; }
        }
        return best;
    }

    // The pair of connection points of two cards that are closest to each other.
    function autoSides(a, b) {
        let best = { fromSide: 'right', toSide: 'left' }, bestDist = Infinity;
        if (!a || !b) return best;
        for (const fromSide of SIDES) {
            for (const toSide of SIDES) {
                const p = portPoint(a, fromSide), q = portPoint(b, toSide);
                const d = (p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y);
                if (d < bestDist) { best = { fromSide, toSide }; bestDist = d; }
            }
        }
        return best;
    }

    function normalizeCard(raw) {
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
        return {
            id: raw.id.slice(0, 40),
            x: Math.round(clamp(num(raw.x, 0), -LIMITS.coord, LIMITS.coord)),
            y: Math.round(clamp(num(raw.y, 0), -LIMITS.coord, LIMITS.coord)),
            w: Math.round(clamp(num(raw.w, DEFAULT_SIZE.w), LIMITS.minW, LIMITS.maxW)),
            h: Math.round(clamp(num(raw.h, DEFAULT_SIZE.h), LIMITS.minH, LIMITS.maxH)),
            title: str(raw.title, LIMITS.title),
            text: str(raw.text, LIMITS.text),
            color: COLORS.includes(raw.color) ? raw.color : 'plain',
            icon: ICON_KEYS.has(raw.icon) ? raw.icon : 'note',
        };
    }

    const linkKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

    // A clean copy of whatever was stored: invalid cards and links are dropped,
    // numbers and texts are limited, links point at existing cards only.
    function normalize(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const cards = [];
        const ids = new Set();
        for (const c of Array.isArray(src.cards) ? src.cards : []) {
            const card = normalizeCard(c);
            if (!card || ids.has(card.id) || cards.length >= LIMITS.cards) continue;
            ids.add(card.id);
            cards.push(card);
        }
        const links = [];
        const seen = new Set();
        for (const l of Array.isArray(src.links) ? src.links : []) {
            if (!l || typeof l !== 'object' || links.length >= LIMITS.links) continue;
            const from = String(l.from || ''), to = String(l.to || '');
            if (from === to || !ids.has(from) || !ids.has(to)) continue;
            const key = linkKey(from, to);
            if (seen.has(key)) continue;
            seen.add(key);
            // Links stored without connection points get the pair that faces each other.
            const auto = autoSides(cards.find((c) => c.id === from), cards.find((c) => c.id === to));
            links.push({
                id: typeof l.id === 'string' && l.id ? l.id.slice(0, 40) : newId(),
                from, to,
                fromSide: SIDES.includes(l.fromSide) ? l.fromSide : auto.fromSide,
                toSide: SIDES.includes(l.toSide) ? l.toSide : auto.toSide,
            });
        }
        return { cards, links };
    }

    const emptyBoard = () => ({ cards: [], links: [] });
    const isEmpty = (board) => normalize(board).cards.length === 0;
    const equal = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

    // Returns { board, card }; card is null when the board is full.
    function addCard(board, props) {
        const next = normalize(board);
        if (next.cards.length >= LIMITS.cards) return { board: next, card: null };
        const card = normalizeCard(Object.assign({ w: DEFAULT_SIZE.w, h: DEFAULT_SIZE.h }, props, { id: newId() }));
        next.cards.push(card);
        return { board: next, card };
    }

    function updateCard(board, id, patch) {
        const next = normalize(board);
        const i = next.cards.findIndex((c) => c.id === id);
        if (i >= 0) next.cards[i] = normalizeCard(Object.assign({}, next.cards[i], patch, { id }));
        return next;
    }

    // Removing a card removes its links too.
    function removeCard(board, id) {
        const next = normalize(board);
        next.cards = next.cards.filter((c) => c.id !== id);
        next.links = next.links.filter((l) => l.from !== id && l.to !== id);
        return next;
    }

    function findLink(board, a, b) {
        const key = linkKey(a, b);
        return (board.links || []).find((l) => linkKey(l.from, l.to) === key) || null;
    }

    // Connects two cards, or disconnects them if they already are.
    function toggleLink(board, a, b, fromSide, toSide) {
        const next = normalize(board);
        const existing = findLink(next, a, b);
        if (existing) {
            next.links = next.links.filter((l) => l !== existing);
            return next;
        }
        const has = (id) => next.cards.some((c) => c.id === id);
        if (a === b || !has(a) || !has(b) || next.links.length >= LIMITS.links) return next;
        const auto = autoSides(next.cards.find((c) => c.id === a), next.cards.find((c) => c.id === b));
        next.links.push({
            id: newId(), from: a, to: b,
            fromSide: SIDES.includes(fromSide) ? fromSide : auto.fromSide,
            toSide: SIDES.includes(toSide) ? toSide : auto.toSide,
        });
        return next;
    }

    // Connects card a at `fromSide` with card b at `toSide`. Two cards have at
    // most one connection: connecting them again moves it to the new points.
    function addLink(board, a, b, fromSide, toSide) {
        const next = normalize(board);
        const existing = findLink(next, a, b);
        if (!existing) return toggleLink(next, a, b, fromSide, toSide);
        const sideOf = (cardId) => (cardId === a ? fromSide : toSide);
        if (SIDES.includes(sideOf(existing.from))) existing.fromSide = sideOf(existing.from);
        if (SIDES.includes(sideOf(existing.to))) existing.toSide = sideOf(existing.to);
        return next;
    }

    function removeLink(board, id) {
        const next = normalize(board);
        next.links = next.links.filter((l) => l.id !== id);
        return next;
    }

    // Smallest rectangle around all cards, or null for an empty board.
    function bounds(board) {
        const cards = (board && board.cards) || [];
        if (!cards.length) return null;
        const x1 = Math.min(...cards.map((c) => c.x)), y1 = Math.min(...cards.map((c) => c.y));
        const x2 = Math.max(...cards.map((c) => c.x + c.w)), y2 = Math.max(...cards.map((c) => c.y + c.h));
        return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }

    // Where the line from a card's centre towards (tx, ty) leaves the card.
    function edgePoint(card, tx, ty) {
        const cx = card.x + card.w / 2, cy = card.y + card.h / 2;
        const dx = tx - cx, dy = ty - cy;
        if (dx === 0 && dy === 0) return { x: cx, y: cy };
        const scale = Math.min(
            dx !== 0 ? (card.w / 2) / Math.abs(dx) : Infinity,
            dy !== 0 ? (card.h / 2) / Math.abs(dy) : Infinity
        );
        return { x: cx + dx * scale, y: cy + dy * scale };
    }

    // End points of a link's line: from connection point to connection point.
    // Without a link (or without sides on it) the closest pair is used.
    function linkLine(a, b, link) {
        const auto = autoSides(a, b);
        const p1 = portPoint(a, link && SIDES.includes(link.fromSide) ? link.fromSide : auto.fromSide);
        const p2 = portPoint(b, link && SIDES.includes(link.toSide) ? link.toSide : auto.toSide);
        return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    }

    // A free spot for a new card near (x, y): steps diagonally past cards that
    // already sit exactly there.
    function freeSpot(board, x, y) {
        const cards = (board && board.cards) || [];
        let px = Math.round(x), py = Math.round(y);
        for (let i = 0; i < 40 && cards.some((c) => Math.abs(c.x - px) < 12 && Math.abs(c.y - py) < 12); i++) {
            px += 24; py += 24;
        }
        return { x: px, y: py };
    }

    // View (pan + zoom) that shows the whole board inside a viewport.
    const ZOOM = { min: 0.3, max: 2, step: 1.2 };
    function fitView(board, width, height) {
        const b = bounds(board);
        if (!b || width <= 0 || height <= 0) return { x: 0, y: 0, zoom: 1 };
        const pad = 32;
        const zoom = clamp(Math.min((width - 2 * pad) / b.w, (height - 2 * pad) / b.h, 1), ZOOM.min, ZOOM.max);
        return {
            zoom,
            x: Math.round((width - b.w * zoom) / 2 - b.x * zoom),
            y: Math.round((height - b.h * zoom) / 2 - b.y * zoom),
        };
    }

    // Undo / redo. Boards are values that are never changed in place, so the
    // history simply keeps the earlier ones. record() is called with the board
    // as it is before a change. Changes that share a `key` and follow each
    // other within `mergeMs` (typing in one field) form a single step.
    function createHistory(limit, mergeMs) {
        const max = limit || 100;
        const merge = mergeMs === undefined ? 1500 : mergeMs;
        let past = [], future = [];
        let lastKey = null, lastTime = 0;
        return {
            record(board, key, now) {
                const t = now === undefined ? Date.now() : now;
                if (key && key === lastKey && t - lastTime < merge) { lastTime = t; return; }
                past.push(board);
                if (past.length > max) past.shift();
                future = [];
                lastKey = key || null;
                lastTime = t;
            },
            // Both take the current board and return the one to show, or null.
            undo(current) {
                if (!past.length) return null;
                future.push(current);
                lastKey = null;
                return past.pop();
            },
            redo(current) {
                if (!future.length) return null;
                past.push(current);
                lastKey = null;
                return future.pop();
            },
            canUndo: () => past.length > 0,
            canRedo: () => future.length > 0,
            clear() { past = []; future = []; lastKey = null; },
        };
    }

    // ---- UI -------------------------------------------------------------------

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const VIEW_PREFIX = 'olNotesView:';

    function el(tag, className, attrs) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (attrs) for (const k of Object.keys(attrs)) node.setAttribute(k, attrs[k]);
        return node;
    }

    function iconButton(className, icon, label) {
        const b = el('button', className, { type: 'button', title: label, 'aria-label': label });
        b.appendChild(el('i', 'fas ' + icon, { 'aria-hidden': 'true' }));
        return b;
    }

    function mount(host, options) {
        const opts = options || {};
        let board = emptyBoard();
        let view = { x: 0, y: 0, zoom: 1 };
        let viewKey = '';
        let viewLoaded = false;      // false until a stored or fitted view was applied
        let selectedLink = null;     // link id
        const cardEls = new Map();   // card id -> element
        let iconMenu = null;         // { id, el } while the icon menu of a card is open
        const history = createHistory();
        const isMac = /Mac|iPhone|iPad/.test((root.navigator && root.navigator.platform) || '');
        const undoKeys = isMac ? '\u2318Z' : 'Ctrl+Z';

        host.textContent = '';
        const rootEl = el('div', 'notes-board');
        const toolbar = el('div', 'notes-toolbar');
        const addBtn = el('button', 'btn btn-primary btn-small', { type: 'button' });
        addBtn.appendChild(el('i', 'fas fa-plus', { 'aria-hidden': 'true' }));
        addBtn.appendChild(document.createTextNode(' Add note'));
        const unlinkBtn = el('button', 'btn btn-danger btn-small', { type: 'button', hidden: '' });
        unlinkBtn.appendChild(el('i', 'fas fa-unlink', { 'aria-hidden': 'true' }));
        unlinkBtn.appendChild(document.createTextNode(' Remove connection'));
        const zoomBox = el('span', 'notes-zoom');
        const zoomOut = iconButton('icon-btn', 'fa-minus', 'Zoom out');
        const zoomLabel = el('span', 'notes-zoom-label');
        const zoomIn = iconButton('icon-btn', 'fa-plus', 'Zoom in');
        const fitBtn = el('button', 'btn btn-small', { type: 'button', title: 'Show all notes' });
        fitBtn.textContent = 'Show all';
        zoomBox.append(zoomOut, zoomLabel, zoomIn, fitBtn);
        const undoBtn = iconButton('icon-btn', 'fa-undo', 'Undo (' + undoKeys + ')');
        const redoBtn = iconButton('icon-btn', 'fa-redo', 'Redo (' + (isMac ? '\u21e7\u2318Z' : 'Ctrl+Y') + ')');
        toolbar.append(addBtn, undoBtn, redoBtn, unlinkBtn, zoomBox);

        const hint = el('p', 'field-help notes-hint');
        const viewport = el('div', 'notes-viewport', { tabindex: '0', 'aria-label': 'Notes board' });
        const world = el('div', 'notes-world');
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'notes-links');
        svg.setAttribute('aria-hidden', 'true');
        world.appendChild(svg);
        const empty = el('p', 'empty-note notes-empty');
        empty.textContent = 'No notes yet. Use "Add note" or double-click the board.';
        viewport.append(world, empty);
        rootEl.append(toolbar, hint, viewport);
        host.appendChild(rootEl);

        const DEFAULT_HINT = 'Drag a note by its coloured bar, drag the board to move around. To connect two notes, drag from a dot on the edge of one to a dot on the other.';
        const setHint = (text) => { hint.textContent = text || DEFAULT_HINT; };
        setHint();

        // -- view ---------------------------------------------------------------

        function applyView() {
            world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
            zoomLabel.textContent = Math.round(view.zoom * 100) + '%';
        }

        function saveView() {
            if (!viewKey) return;
            try { localStorage.setItem(VIEW_PREFIX + viewKey, JSON.stringify(view)); } catch { /* private mode */ }
        }

        function loadStoredView() {
            try {
                const v = JSON.parse(localStorage.getItem(VIEW_PREFIX + viewKey) || 'null');
                if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.zoom)) {
                    return { x: v.x, y: v.y, zoom: clamp(v.zoom, ZOOM.min, ZOOM.max) };
                }
            } catch { /* ignore */ }
            return null;
        }

        function fit() {
            const r = viewport.getBoundingClientRect();
            view = fitView(board, r.width, r.height);
            applyView();
            saveView();
        }

        // The board is laid out while its tab is hidden (size 0); the view is
        // chosen the first time it is visible.
        function ensureView() {
            if (viewLoaded) return;
            const r = viewport.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return;
            viewLoaded = true;
            const stored = loadStoredView();
            if (stored) { view = stored; applyView(); } else fit();
        }

        function zoomAt(factor, clientX, clientY) {
            const r = viewport.getBoundingClientRect();
            const px = clientX === undefined ? r.width / 2 : clientX - r.left;
            const py = clientY === undefined ? r.height / 2 : clientY - r.top;
            const zoom = clamp(view.zoom * factor, ZOOM.min, ZOOM.max);
            const k = zoom / view.zoom;
            view = { zoom, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
            applyView();
            saveView();
        }

        const toWorld = (clientX, clientY) => {
            const r = viewport.getBoundingClientRect();
            return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
        };

        // -- rendering ----------------------------------------------------------

        function updateHistoryButtons() {
            undoBtn.disabled = !history.canUndo();
            redoBtn.disabled = !history.canRedo();
        }

        // Remember the board as it is now, before it is changed.
        function remember(key) {
            history.record(board, key);
            updateHistoryButtons();
        }

        function stepHistory(direction) {
            const next = direction === 'undo' ? history.undo(board) : history.redo(board);
            updateHistoryButtons();
            if (!next) return;
            closeIconMenu();
            selectedLink = null;
            // The field being typed in is not overwritten by render(); give it up.
            if (rootEl.contains(document.activeElement) && document.activeElement !== viewport) document.activeElement.blur();
            board = next;
            render();
            setHint();
            emit();
        }

        function emit() {
            if (typeof opts.onChange === 'function') opts.onChange(normalize(board));
        }

        function placeCard(node, card) {
            node.style.left = card.x + 'px';
            node.style.top = card.y + 'px';
            node.style.width = card.w + 'px';
            node.style.height = card.h + 'px';
        }

        function buildCard(card) {
            const node = el('div', 'note-card', { 'data-id': card.id });
            const bar = el('div', 'note-card-bar', { title: 'Drag to move' });
            const head = el('div', 'note-card-head');
            const title = el('input', 'note-card-title', { type: 'text', placeholder: 'Title', maxlength: String(LIMITS.title), 'aria-label': 'Note title', spellcheck: 'false' });
            const remove = iconButton('remove-item note-card-remove', 'fa-times', 'Delete note');
            const kind = iconButton('icon-btn note-card-kind', iconOf(card.icon).icon, 'What is this note about?');
            kind.setAttribute('aria-haspopup', 'true');
            kind.setAttribute('aria-expanded', 'false');
            head.append(kind, title, remove);
            const text = el('textarea', 'note-card-text', { placeholder: 'Write here…', maxlength: String(LIMITS.text), 'aria-label': 'Note text' });
            const foot = el('div', 'note-card-foot');
            for (const color of COLORS) {
                const sw = el('button', 'note-swatch note-card--' + color, { type: 'button', 'data-color': color, title: 'Colour: ' + color, 'aria-label': 'Colour ' + color });
                foot.appendChild(sw);
            }
            const grip = el('span', 'note-card-resize', { title: 'Drag to resize' });
            node.append(bar, head, text, foot, grip);
            // Connection points: drag from one onto another note to connect them.
            for (const side of SIDES) {
                const port = el('span', 'note-card-port note-card-port--' + side, { title: 'Drag onto another note to connect' });
                port.addEventListener('pointerdown', (ev) => startLinkDrag(ev, card.id, side));
                node.appendChild(port);
            }

            title.addEventListener('input', () => { remember('title:' + card.id); board = updateCard(board, card.id, { title: title.value }); emit(); });
            text.addEventListener('input', () => { remember('text:' + card.id); board = updateCard(board, card.id, { text: text.value }); emit(); });
            remove.addEventListener('click', (ev) => { ev.stopPropagation(); deleteCard(card.id); });
            kind.addEventListener('click', (ev) => { ev.stopPropagation(); toggleIconMenu(card.id); });
            foot.addEventListener('click', (ev) => {
                const sw = ev.target.closest('[data-color]');
                if (!sw) return;
                remember();
                board = updateCard(board, card.id, { color: sw.getAttribute('data-color') });
                render();
                emit();
            });
            bar.addEventListener('pointerdown', (ev) => startCardDrag(ev, card.id, 'move'));
            grip.addEventListener('pointerdown', (ev) => startCardDrag(ev, card.id, 'resize'));
            return node;
        }

        function renderCard(card) {
            let node = cardEls.get(card.id);
            if (!node) {
                node = buildCard(card);
                cardEls.set(card.id, node);
                world.appendChild(node);
            }
            placeCard(node, card);
            node.className = 'note-card note-card--' + card.color + (iconMenu && iconMenu.id === card.id ? ' is-menu-open' : '');
            const kind = node.querySelector('.note-card-kind');
            const info = iconOf(card.icon);
            kind.firstChild.className = 'fas ' + info.icon;
            kind.title = info.label + ' (click to change)';
            kind.setAttribute('aria-label', 'Kind of note: ' + info.label);
            const active = document.activeElement;
            const title = node.querySelector('.note-card-title');
            const text = node.querySelector('.note-card-text');
            // Never overwrite the field the user is typing in.
            if (title !== active && title.value !== card.title) title.value = card.title;
            if (text !== active && text.value !== card.text) text.value = card.text;
            node.querySelectorAll('.note-swatch').forEach((sw) => {
                sw.classList.toggle('is-selected', sw.getAttribute('data-color') === card.color);
            });
        }

        function renderLinks() {
            while (svg.firstChild) svg.removeChild(svg.firstChild);
            const byId = new Map(board.cards.map((c) => [c.id, c]));
            if (selectedLink && !board.links.some((l) => l.id === selectedLink)) selectedLink = null;
            for (const l of board.links) {
                const a = byId.get(l.from), b = byId.get(l.to);
                if (!a || !b) continue;
                const p = linkLine(a, b, l);
                const g = document.createElementNS(SVG_NS, 'g');
                g.setAttribute('class', 'notes-link' + (l.id === selectedLink ? ' is-selected' : ''));
                for (const cls of ['notes-link-hit', 'notes-link-line']) {
                    const line = document.createElementNS(SVG_NS, 'line');
                    line.setAttribute('class', cls);
                    line.setAttribute('x1', p.x1); line.setAttribute('y1', p.y1);
                    line.setAttribute('x2', p.x2); line.setAttribute('y2', p.y2);
                    g.appendChild(line);
                }
                g.addEventListener('pointerdown', (ev) => ev.stopPropagation());
                g.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    selectedLink = selectedLink === l.id ? null : l.id;
                    renderLinks();
                });
                svg.appendChild(g);
            }
            unlinkBtn.hidden = !selectedLink;
        }

        function render() {
            const ids = new Set(board.cards.map((c) => c.id));
            if (iconMenu && !ids.has(iconMenu.id)) closeIconMenu();
            for (const [id, node] of cardEls) {
                if (!ids.has(id)) { node.remove(); cardEls.delete(id); }
            }
            board.cards.forEach(renderCard);
            renderLinks();
            empty.hidden = board.cards.length > 0;
            applyView();
        }

        // -- actions ------------------------------------------------------------

        // The icon menu: a grid of all kinds, opened from the icon beside the title.
        function closeIconMenu() {
            if (!iconMenu) return;
            const node = cardEls.get(iconMenu.id);
            iconMenu.el.remove();
            document.removeEventListener('pointerdown', onMenuOutside, true);
            if (node) {
                node.classList.remove('is-menu-open');
                node.querySelector('.note-card-kind').setAttribute('aria-expanded', 'false');
            }
            iconMenu = null;
        }

        function onMenuOutside(ev) {
            if (iconMenu && !iconMenu.el.contains(ev.target) && !ev.target.closest('.note-card-kind')) closeIconMenu();
        }

        function toggleIconMenu(id) {
            const wasOpen = iconMenu && iconMenu.id === id;
            closeIconMenu();
            const node = cardEls.get(id);
            const card = board.cards.find((c) => c.id === id);
            if (wasOpen || !node || !card) return;
            const menu = el('div', 'note-icon-menu', { role: 'menu', 'aria-label': 'Kind of note' });
            for (const info of ICONS) {
                const option = iconButton('note-icon-option' + (info.key === card.icon ? ' is-selected' : ''), info.icon, info.label);
                option.setAttribute('role', 'menuitemradio');
                option.setAttribute('aria-checked', String(info.key === card.icon));
                option.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    closeIconMenu();
                    remember();
                    board = updateCard(board, id, { icon: info.key });
                    render();
                    emit();
                    const btn = cardEls.get(id) && cardEls.get(id).querySelector('.note-card-kind');
                    if (btn) btn.focus({ preventScroll: true });
                });
                menu.appendChild(option);
            }
            node.appendChild(menu);
            node.classList.add('is-menu-open');
            node.querySelector('.note-card-kind').setAttribute('aria-expanded', 'true');
            iconMenu = { id, el: menu };
            document.addEventListener('pointerdown', onMenuOutside, true);
            const current = menu.querySelector('.is-selected') || menu.firstChild;
            if (current) current.focus({ preventScroll: true });
        }

        function addCardAt(x, y, focus) {
            const spot = freeSpot(board, x, y);
            const res = addCard(board, spot);
            if (!res.card) {
                setHint(`The board is full (${LIMITS.cards} notes).`);
                return;
            }
            remember();
            board = res.board;
            render();
            emit();
            if (focus) {
                const node = cardEls.get(res.card.id);
                if (node) node.querySelector('.note-card-title').focus({ preventScroll: true });
            }
        }

        function addCardInView() {
            ensureView();
            const r = viewport.getBoundingClientRect();
            const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
            addCardAt(c.x - DEFAULT_SIZE.w / 2, c.y - DEFAULT_SIZE.h / 2, true);
        }

        function deleteCard(id) {
            const card = board.cards.find((c) => c.id === id);
            if (!card) return;
            // No confirmation: a deleted note comes back with Undo.
            remember();
            board = removeCard(board, id);
            render();
            emit();
            setHint('Note deleted. Bring it back with Undo (' + undoKeys + ').');
        }

        function removeSelectedLink() {
            if (!selectedLink) return;
            remember();
            board = removeLink(board, selectedLink);
            selectedLink = null;
            render();
            emit();
        }

        // -- pointer handling ---------------------------------------------------

        function startCardDrag(ev, id, mode) {
            if (ev.button !== undefined && ev.button !== 0) return;
            const card = board.cards.find((c) => c.id === id);
            const node = cardEls.get(id);
            if (!card || !node) return;
            ev.preventDefault();
            ev.stopPropagation();
            const start = { x: ev.clientX, y: ev.clientY, card: Object.assign({}, card) };
            const target = ev.currentTarget;
            target.setPointerCapture(ev.pointerId);
            node.classList.add('is-dragging');
            let moved = false;

            const onMove = (e) => {
                const dx = (e.clientX - start.x) / view.zoom, dy = (e.clientY - start.y) / view.zoom;
                if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
                if (!moved) remember();
                moved = true;
                const patch = mode === 'move'
                    ? { x: start.card.x + dx, y: start.card.y + dy }
                    : { w: start.card.w + dx, h: start.card.h + dy };
                board = updateCard(board, id, patch);
                placeCard(node, board.cards.find((c) => c.id === id));
                renderLinks();
            };
            const onUp = () => {
                target.removeEventListener('pointermove', onMove);
                target.removeEventListener('pointerup', onUp);
                target.removeEventListener('pointercancel', onUp);
                node.classList.remove('is-dragging');
                if (moved) emit();
            };
            target.addEventListener('pointermove', onMove);
            target.addEventListener('pointerup', onUp);
            target.addEventListener('pointercancel', onUp);
        }

        // Dragging from a connection point draws a line that follows the
        // pointer; dropping it on another note connects the two.
        function startLinkDrag(ev, id, side) {
            if (ev.button !== undefined && ev.button !== 0) return;
            const card = board.cards.find((c) => c.id === id);
            const node = cardEls.get(id);
            if (!card || !node) return;
            ev.preventDefault();
            ev.stopPropagation();
            const port = ev.currentTarget;
            port.setPointerCapture(ev.pointerId);
            const from = portPoint(card, side);
            const draft = document.createElementNS(SVG_NS, 'line');
            draft.setAttribute('class', 'notes-link-draft');
            draft.setAttribute('x1', from.x); draft.setAttribute('y1', from.y);
            draft.setAttribute('x2', from.x); draft.setAttribute('y2', from.y);
            svg.appendChild(draft);
            selectedLink = null;
            rootEl.classList.add('is-linking');
            node.classList.add('is-link-source');
            port.classList.add('is-port-source');
            setHint('Drop the line on a dot of the note you want to connect.');
            let target = null;           // { id, side } of the connection point aimed at

            // The connection point aimed at: the one closest to the pointer on
            // the card under it. The dots stick out of the card, so a card also
            // counts while the pointer is on one of its dots.
            const targetAt = (e) => {
                const hit = document.elementFromPoint(e.clientX, e.clientY);
                const cardEl = hit && hit.closest ? hit.closest('.note-card') : null;
                const tid = cardEl && rootEl.contains(cardEl) ? cardEl.getAttribute('data-id') : null;
                const tcard = tid && tid !== id ? board.cards.find((c) => c.id === tid) : null;
                if (!tcard) return null;
                const p = toWorld(e.clientX, e.clientY);
                return { id: tid, side: nearestSide(tcard, p.x, p.y) };
            };
            const portEl = (t) => (t && cardEls.get(t.id) ? cardEls.get(t.id).querySelector('.note-card-port--' + t.side) : null);
            const mark = (t) => {
                if (target && t && target.id === t.id && target.side === t.side) return;
                if (target) {
                    const old = cardEls.get(target.id);
                    if (old) old.classList.remove('is-link-target');
                    if (portEl(target)) portEl(target).classList.remove('is-port-target');
                }
                target = t;
                if (target) {
                    cardEls.get(target.id).classList.add('is-link-target');
                    if (portEl(target)) portEl(target).classList.add('is-port-target');
                }
            };
            const onMove = (e) => {
                mark(targetAt(e));
                // The line snaps to the connection point it would be attached to.
                const tcard = target && board.cards.find((c) => c.id === target.id);
                const p = tcard ? portPoint(tcard, target.side) : toWorld(e.clientX, e.clientY);
                draft.setAttribute('x2', p.x); draft.setAttribute('y2', p.y);
            };
            const finish = (e, cancelled) => {
                port.removeEventListener('pointermove', onMove);
                port.removeEventListener('pointerup', onUp);
                port.removeEventListener('pointercancel', onCancel);
                const dropOn = cancelled ? null : targetAt(e);
                mark(null);
                draft.remove();
                rootEl.classList.remove('is-linking');
                node.classList.remove('is-link-source');
                port.classList.remove('is-port-source');
                setHint();
                if (!dropOn) { renderLinks(); return; }
                const next = addLink(board, id, dropOn.id, side, dropOn.side);
                if (JSON.stringify(next.links) === JSON.stringify(board.links)) { renderLinks(); return; }
                remember();
                board = next;
                render();
                emit();
            };
            const onUp = (e) => finish(e, false);
            const onCancel = (e) => finish(e, true);
            port.addEventListener('pointermove', onMove);
            port.addEventListener('pointerup', onUp);
            port.addEventListener('pointercancel', onCancel);
        }

        // Dragging the background pans; two fingers zoom.
        const pointers = new Map();
        let pan = null;
        let pinch = null;
        const isBackground = (target) => target === viewport || target === world || target === svg || target === empty;

        viewport.addEventListener('pointerdown', (ev) => {
            if (!isBackground(ev.target)) return;
            if (ev.button !== undefined && ev.button !== 0) return;
            viewport.setPointerCapture(ev.pointerId);
            pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
            if (pointers.size === 1) {
                pan = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y, moved: false };
            } else if (pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.zoom };
                pan = null;
            }
        });

        viewport.addEventListener('pointermove', (ev) => {
            if (!pointers.has(ev.pointerId)) return;
            pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
            if (pinch && pointers.size >= 2) {
                const [a, b] = [...pointers.values()];
                const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
                const target = clamp(pinch.zoom * (dist / pinch.dist), ZOOM.min, ZOOM.max);
                zoomAt(target / view.zoom, (a.x + b.x) / 2, (a.y + b.y) / 2);
            } else if (pan) {
                const dx = ev.clientX - pan.x, dy = ev.clientY - pan.y;
                if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
                pan.moved = true;
                viewport.classList.add('is-panning');
                view = { zoom: view.zoom, x: pan.vx + dx, y: pan.vy + dy };
                applyView();
            }
        });

        const endPointer = (ev) => {
            if (!pointers.has(ev.pointerId)) return;
            pointers.delete(ev.pointerId);
            if (pointers.size < 2) pinch = null;
            if (pointers.size === 0) {
                viewport.classList.remove('is-panning');
                if (pan && pan.moved) saveView();
                else if (pan) {
                    // A plain click on the background drops the selection.
                    if (selectedLink) { selectedLink = null; renderLinks(); }
                }
                pan = null;
            }
        };
        viewport.addEventListener('pointerup', endPointer);
        viewport.addEventListener('pointercancel', endPointer);

        viewport.addEventListener('dblclick', (ev) => {
            if (!isBackground(ev.target)) return;
            const p = toWorld(ev.clientX, ev.clientY);
            addCardAt(p.x - DEFAULT_SIZE.w / 2, p.y - 20, true);
        });

        // Ctrl/Cmd + wheel (and trackpad pinch) zooms; a plain wheel scrolls the page.
        viewport.addEventListener('wheel', (ev) => {
            if (!ev.ctrlKey && !ev.metaKey) return;
            ev.preventDefault();
            zoomAt(Math.exp(-ev.deltaY * 0.01), ev.clientX, ev.clientY);
        }, { passive: false });

        rootEl.addEventListener('keydown', (ev) => {
            const typing = ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement;
            if (ev.key === 'Escape') {
                if (iconMenu) { const id = iconMenu.id; closeIconMenu(); ev.stopPropagation(); const btn = cardEls.get(id) && cardEls.get(id).querySelector('.note-card-kind'); if (btn) btn.focus({ preventScroll: true }); }
                else if (selectedLink) { selectedLink = null; renderLinks(); ev.stopPropagation(); }
            } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedLink && !typing) {
                ev.preventDefault();
                removeSelectedLink();
            }
        });

        // Undo / redo by keyboard, whenever the board is on screen. In a text
        // field the browser's own undo of the typing applies instead.
        function onUndoKey(ev) {
            if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
            const key = String(ev.key || '').toLowerCase();
            const redo = (key === 'z' && ev.shiftKey) || key === 'y';
            if (!redo && key !== 'z') return;
            if (!rootEl.getClientRects().length) return;
            const t = ev.target;
            const editable = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
            if (editable) return;
            ev.preventDefault();
            stepHistory(redo ? 'redo' : 'undo');
        }
        document.addEventListener('keydown', onUndoKey);
        undoBtn.addEventListener('click', () => stepHistory('undo'));
        redoBtn.addEventListener('click', () => stepHistory('redo'));
        updateHistoryButtons();

        addBtn.addEventListener('click', addCardInView);
        unlinkBtn.addEventListener('click', removeSelectedLink);
        zoomIn.addEventListener('click', () => zoomAt(ZOOM.step));
        zoomOut.addEventListener('click', () => zoomAt(1 / ZOOM.step));
        fitBtn.addEventListener('click', fit);

        render();

        return {
            // New data (another character, or a remote update of this one).
            // `key` identifies the character; a new key resets view and selection.
            setBoard(next, key) {
                const k = key === undefined ? viewKey : String(key || '');
                if (k !== viewKey) {
                    closeIconMenu();
                    viewKey = k;
                    viewLoaded = false;
                    selectedLink = null;
                    setHint();
                    view = { x: 0, y: 0, zoom: 1 };
                    history.clear();
                } else if (!equal(next, board)) {
                    // Changed from outside (another device, the GM): the steps
                    // recorded here no longer lead back to what is shown.
                    history.clear();
                }
                board = normalize(next);
                updateHistoryButtons();
                render();
                ensureView();
            },
            getBoard: () => normalize(board),
            // Call when the board becomes visible (its tab was opened).
            refresh() { ensureView(); applyView(); },
            destroy() { document.removeEventListener('keydown', onUndoKey); host.textContent = ''; cardEls.clear(); },
        };
    }

    return {
        LIMITS, COLORS, ICONS, iconOf, DEFAULT_SIZE, ZOOM,
        emptyBoard, normalize, isEmpty, equal,
        addCard, updateCard, removeCard,
        SIDES, findLink, addLink, toggleLink, removeLink,
        createHistory,
        bounds, edgePoint, portPoint, nearestSide, autoSides, linkLine, freeSpot, fitView,
        mount,
    };
});
