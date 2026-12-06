// Unit tests for the model part of client/notes-board.js (the campaign notes
// board). Pure functions: no browser, no server and no database needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import NB from '../../client/notes-board.js';

const card = (id, extra = {}) => ({ id, x: 0, y: 0, w: 220, h: 150, title: '', text: '', color: 'plain', icon: 'note', ...extra });
const boardOf = (...ids) => ({ cards: ids.map((id, i) => card(id, { x: i * 300 })), links: [] });

describe('normalize', () => {
  test('anything that is not a board becomes an empty board', () => {
    for (const bad of [undefined, null, 'x', 5, [], { cards: 'no', links: 7 }]) {
      assert.deepEqual(NB.normalize(bad), { cards: [], links: [] });
    }
    assert.equal(NB.isEmpty(undefined), true);
  });

  test('keeps a valid board unchanged', () => {
    const board = { cards: [card('a', { title: 'Tavern', text: 'Meet the informant', color: 'gold' }), card('b', { x: 400, y: -80 })], links: [{ id: 'l1', from: 'a', to: 'b' }] };
    assert.deepEqual(NB.normalize(board), board);
  });

  test('drops cards without an id and duplicate ids', () => {
    const out = NB.normalize({ cards: [card('a'), { x: 1 }, null, card('a', { title: 'again' }), card('')] });
    assert.deepEqual(out.cards.map((c) => c.id), ['a']);
    assert.equal(out.cards[0].title, '');
  });

  test('limits sizes, coordinates, texts and colours', () => {
    const [c] = NB.normalize({ cards: [card('a', { w: 5, h: 99999, x: 1e9, y: 'abc', title: 'T'.repeat(500), text: 'x'.repeat(9000), color: 'pink' })] }).cards;
    assert.equal(c.w, NB.LIMITS.minW);
    assert.equal(c.h, NB.LIMITS.maxH);
    assert.equal(c.x, NB.LIMITS.coord);
    assert.equal(c.y, 0);
    assert.equal(c.title.length, NB.LIMITS.title);
    assert.equal(c.text.length, NB.LIMITS.text);
    assert.equal(c.color, 'plain');
  });

  test('a card without an icon, or with an unknown one, is a plain note', () => {
    const out = NB.normalize({ cards: [{ id: 'a' }, card('b', { icon: 'unicorn' }), card('c', { icon: 'monster' })] }).cards;
    assert.deepEqual(out.map((c) => c.icon), ['note', 'note', 'monster']);
  });

  test('non-string title and text become empty strings', () => {
    const [c] = NB.normalize({ cards: [card('a', { title: 12, text: { evil: true } })] }).cards;
    assert.equal(c.title, '');
    assert.equal(c.text, '');
  });

  test('drops links to missing cards, self links and duplicates in either direction', () => {
    const out = NB.normalize({
      cards: [card('a'), card('b'), card('c')],
      links: [{ id: '1', from: 'a', to: 'b' }, { id: '2', from: 'b', to: 'a' }, { id: '3', from: 'a', to: 'a' }, { id: '4', from: 'a', to: 'zzz' }, null, { id: '5', from: 'b', to: 'c' }],
    });
    assert.deepEqual(out.links.map((l) => l.id), ['1', '5']);
  });

  test('caps the number of cards', () => {
    const many = { cards: Array.from({ length: NB.LIMITS.cards + 25 }, (_, i) => card('c' + i)) };
    assert.equal(NB.normalize(many).cards.length, NB.LIMITS.cards);
  });

  test('does not mutate its input', () => {
    const raw = { cards: [card('a', { w: 5 })], links: [] };
    NB.normalize(raw);
    assert.equal(raw.cards[0].w, 5);
  });
});

describe('cards', () => {
  test('addCard appends a card with a new id and default size', () => {
    const start = boardOf('a');
    const { board, card: added } = NB.addCard(start, { x: 40, y: 50 });
    assert.equal(board.cards.length, 2);
    assert.equal(start.cards.length, 1, 'input untouched');
    assert.ok(added.id && added.id !== 'a');
    assert.deepEqual({ x: added.x, y: added.y, w: added.w, h: added.h }, { x: 40, y: 50, ...NB.DEFAULT_SIZE });
  });

  test('addCard ignores an id passed in and never reuses one', () => {
    const { board } = NB.addCard(boardOf('a'), { id: 'a', x: 0, y: 0 });
    assert.equal(new Set(board.cards.map((c) => c.id)).size, 2);
  });

  test('addCard refuses once the board is full', () => {
    const full = { cards: Array.from({ length: NB.LIMITS.cards }, (_, i) => card('c' + i)), links: [] };
    const { board, card: added } = NB.addCard(full, { x: 0, y: 0 });
    assert.equal(added, null);
    assert.equal(board.cards.length, NB.LIMITS.cards);
  });

  test('updateCard changes only the given fields and cannot change the id', () => {
    const board = NB.updateCard(boardOf('a', 'b'), 'b', { title: 'Ruins', color: 'red', id: 'hacked' });
    assert.deepEqual(board.cards.map((c) => c.id), ['a', 'b']);
    assert.equal(board.cards[1].title, 'Ruins');
    assert.equal(board.cards[1].color, 'red');
    assert.equal(board.cards[1].x, 300);
    assert.equal(board.cards[0].title, '');
  });

  test('updateCard keeps moves and resizes within the limits', () => {
    const board = NB.updateCard(boardOf('a'), 'a', { x: 12.6, w: 10, h: 5000 });
    assert.deepEqual({ x: board.cards[0].x, w: board.cards[0].w, h: board.cards[0].h }, { x: 13, w: NB.LIMITS.minW, h: NB.LIMITS.maxH });
  });

  test('updateCard with an unknown id changes nothing', () => {
    const start = boardOf('a');
    assert.deepEqual(NB.updateCard(start, 'nope', { title: 'x' }), NB.normalize(start));
  });

  test('removeCard also removes the links of that card', () => {
    let board = boardOf('a', 'b', 'c');
    board = NB.toggleLink(board, 'a', 'b');
    board = NB.toggleLink(board, 'b', 'c');
    board = NB.toggleLink(board, 'a', 'c');
    board = NB.removeCard(board, 'b');
    assert.deepEqual(board.cards.map((c) => c.id), ['a', 'c']);
    assert.equal(board.links.length, 1);
    assert.deepEqual([board.links[0].from, board.links[0].to], ['a', 'c']);
  });
});

describe('links', () => {
  test('toggleLink connects two cards', () => {
    const board = NB.toggleLink(boardOf('a', 'b'), 'a', 'b');
    assert.equal(board.links.length, 1);
    assert.ok(NB.findLink(board, 'a', 'b'));
    assert.ok(NB.findLink(board, 'b', 'a'), 'links have no direction');
  });

  test('toggleLink on connected cards disconnects them, in either direction', () => {
    const linked = NB.toggleLink(boardOf('a', 'b'), 'a', 'b');
    assert.equal(NB.toggleLink(linked, 'b', 'a').links.length, 0);
    assert.equal(NB.toggleLink(linked, 'a', 'b').links.length, 0);
  });

  test('a card cannot be connected to itself or to a missing card', () => {
    assert.equal(NB.toggleLink(boardOf('a', 'b'), 'a', 'a').links.length, 0);
    assert.equal(NB.toggleLink(boardOf('a', 'b'), 'a', 'ghost').links.length, 0);
  });

  test('addLink connects two cards and leaves connected cards connected', () => {
    const once = NB.addLink(boardOf('a', 'b'), 'a', 'b');
    assert.equal(once.links.length, 1);
    const twice = NB.addLink(once, 'b', 'a');
    assert.equal(twice.links.length, 1);
    assert.equal(twice.links[0].id, once.links[0].id);
  });

  test('addLink refuses a self link and a missing card', () => {
    assert.equal(NB.addLink(boardOf('a', 'b'), 'a', 'a').links.length, 0);
    assert.equal(NB.addLink(boardOf('a', 'b'), 'a', 'ghost').links.length, 0);
  });

  test('removeLink removes exactly one link', () => {
    let board = boardOf('a', 'b', 'c');
    board = NB.toggleLink(board, 'a', 'b');
    board = NB.toggleLink(board, 'b', 'c');
    const id = NB.findLink(board, 'a', 'b').id;
    board = NB.removeLink(board, id);
    assert.equal(board.links.length, 1);
    assert.equal(NB.findLink(board, 'a', 'b'), null);
    assert.ok(NB.findLink(board, 'b', 'c'));
  });
});

describe('geometry', () => {
  test('bounds surround all cards; an empty board has none', () => {
    assert.equal(NB.bounds({ cards: [] }), null);
    const b = NB.bounds({ cards: [card('a', { x: -100, y: 20, w: 200, h: 100 }), card('b', { x: 300, y: -50, w: 150, h: 400 })] });
    assert.deepEqual(b, { x: -100, y: -50, w: 550, h: 400 });
  });

  test('edgePoint lies on the border of the card, towards the target', () => {
    const c = card('a', { x: 0, y: 0, w: 200, h: 100 });
    assert.deepEqual(NB.edgePoint(c, 1000, 50), { x: 200, y: 50 });   // straight right
    assert.deepEqual(NB.edgePoint(c, 100, -500), { x: 100, y: 0 });   // straight up
    assert.deepEqual(NB.edgePoint(c, 100, 50), { x: 100, y: 50 });    // target is the centre
    const p = NB.edgePoint(c, 300, 150);                              // through the corner
    assert.deepEqual(p, { x: 200, y: 100 });
  });

  test('portPoint is the middle of each side', () => {
    const c = card('a', { x: 100, y: 40, w: 200, h: 100 });
    assert.deepEqual(NB.SIDES, ['top', 'right', 'bottom', 'left']);
    assert.deepEqual(NB.portPoint(c, 'top'), { x: 200, y: 40 });
    assert.deepEqual(NB.portPoint(c, 'right'), { x: 300, y: 90 });
    assert.deepEqual(NB.portPoint(c, 'bottom'), { x: 200, y: 140 });
    assert.deepEqual(NB.portPoint(c, 'left'), { x: 100, y: 90 });
  });

  test('linkLine runs from edge to edge between two cards', () => {
    const a = card('a', { x: 0, y: 0, w: 200, h: 100 });
    const b = card('b', { x: 500, y: 0, w: 200, h: 100 });
    assert.deepEqual(NB.linkLine(a, b), { x1: 200, y1: 50, x2: 500, y2: 50 });
  });

  test('freeSpot steps past cards that already sit at the spot', () => {
    assert.deepEqual(NB.freeSpot({ cards: [] }, 10.4, 20.6), { x: 10, y: 21 });
    const taken = { cards: [card('a', { x: 10, y: 20 }), card('b', { x: 34, y: 44 })] };
    assert.deepEqual(NB.freeSpot(taken, 10, 20), { x: 58, y: 68 });
  });

  test('fitView centres the board and never zooms in past 100%', () => {
    const one = { cards: [card('a', { x: 1000, y: 1000, w: 200, h: 100 })] };
    const v = NB.fitView(one, 800, 600);
    assert.equal(v.zoom, 1);
    assert.equal(v.x + 1100 * v.zoom, 400, 'card centre is at the viewport centre');
    assert.equal(v.y + 1050 * v.zoom, 300);
  });

  test('fitView zooms out for a large board, within the zoom limits', () => {
    const wide = { cards: [card('a', { x: 0, y: 0 }), card('b', { x: 3000, y: 0 })] };
    const v = NB.fitView(wide, 800, 600);
    assert.ok(v.zoom < 1 && v.zoom >= NB.ZOOM.min);
    const huge = { cards: [card('a', { x: -20000, y: 0 }), card('b', { x: 20000, y: 0 })] };
    assert.equal(NB.fitView(huge, 800, 600).zoom, NB.ZOOM.min);
  });

  test('fitView of an empty board or a hidden viewport is the default view', () => {
    assert.deepEqual(NB.fitView({ cards: [] }, 800, 600), { x: 0, y: 0, zoom: 1 });
    assert.deepEqual(NB.fitView(boardOf('a'), 0, 0), { x: 0, y: 0, zoom: 1 });
  });
});

describe('icons', () => {
  test('every kind has a unique key, a Font Awesome class and a label', () => {
    assert.equal(new Set(NB.ICONS.map((i) => i.key)).size, NB.ICONS.length);
    for (const i of NB.ICONS) {
      assert.match(i.key, /^[a-z]+$/);
      assert.match(i.icon, /^fa-[a-z-]+$/);
      assert.ok(i.label.length > 0);
    }
    assert.equal(NB.ICONS[0].key, 'note', 'the default comes first');
  });

  test('the kinds asked for in the issue discussion exist', () => {
    for (const key of ['house', 'person', 'weapon', 'monster', 'item', 'info']) {
      assert.equal(NB.iconOf(key).key, key);
    }
  });

  test('iconOf falls back to the plain note', () => {
    assert.equal(NB.iconOf('unicorn').key, 'note');
    assert.equal(NB.iconOf(undefined).key, 'note');
  });

  test('updateCard sets a known icon; an unknown one becomes the plain note', () => {
    const board = NB.updateCard(boardOf('a'), 'a', { icon: 'weapon' });
    assert.equal(board.cards[0].icon, 'weapon');
    assert.equal(NB.updateCard(board, 'a', { icon: 'nope' }).cards[0].icon, 'note');
  });
});

describe('comparison', () => {
  test('equal compares normalised boards', () => {
    assert.equal(NB.equal(undefined, { cards: [], links: [] }), true);
    assert.equal(NB.equal(boardOf('a'), boardOf('a')), true);
    assert.equal(NB.equal(boardOf('a'), NB.updateCard(boardOf('a'), 'a', { title: 'x' })), false);
  });
});
