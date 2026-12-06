// Unit tests for client/favorites.js: favourite boons and banes of a character.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import F from '../../client/favorites.js';

describe('the stored list', () => {
  test('normalize keeps clean, unique names', () => {
    assert.deepEqual(F.normalize(['Heal', ' Haste ', 'Heal', '', null, 5, {}]), ['Heal', 'Haste']);
    assert.deepEqual(F.normalize(undefined), []);
    assert.deepEqual(F.normalize('Heal'), []);
  });

  test('toggle adds a name and removes it again', () => {
    const once = F.toggle([], 'Heal');
    assert.deepEqual(once, ['Heal']);
    assert.deepEqual(F.toggle(once, 'Heal'), []);
    assert.deepEqual(F.toggle(['Heal'], 'Haste'), ['Heal', 'Haste']);
  });

  test('toggle returns a new list and ignores an empty name', () => {
    const start = ['Heal'];
    F.toggle(start, 'Haste');
    assert.deepEqual(start, ['Heal']);
    assert.deepEqual(F.toggle(start, '  '), ['Heal']);
    assert.deepEqual(F.toggle(undefined, 'Heal'), ['Heal']);
  });

  test('isFavorite', () => {
    assert.equal(F.isFavorite(['Heal'], 'Heal'), true);
    assert.equal(F.isFavorite(['Heal'], ' Heal '), true);
    assert.equal(F.isFavorite(['Heal'], 'Haste'), false);
    assert.equal(F.isFavorite(undefined, 'Heal'), false);
  });

  test('the list has an upper limit', () => {
    let list = [];
    for (let i = 0; i < F.MAX + 10; i++) list = F.toggle(list, 'Boon ' + i);
    assert.equal(list.length, F.MAX);
  });
});

describe('favourites at the top of a list', () => {
  const list = [{ name: 'Barrier' }, { name: 'Haste' }, { name: 'Heal' }, { name: 'Teleport' }];
  const names = (l) => l.map((e) => e.name).join(',');

  test('favourites come first; both parts keep their order', () => {
    assert.equal(names(F.favoritesFirst(list, ['Teleport', 'Haste'])), 'Haste,Teleport,Barrier,Heal');
  });

  test('without favourites the list is unchanged', () => {
    assert.equal(names(F.favoritesFirst(list, [])), 'Barrier,Haste,Heal,Teleport');
    assert.equal(names(F.favoritesFirst(list, undefined)), 'Barrier,Haste,Heal,Teleport');
  });

  test('a favourite that is not in the list changes nothing', () => {
    assert.equal(names(F.favoritesFirst(list, ['Stunned'])), 'Barrier,Haste,Heal,Teleport');
  });

  test('an entry that is in the list twice moves up twice', () => {
    const twice = [{ name: 'Blinded' }, { name: 'Disarmed', via: 'attribute' }, { name: 'Knockdown' }, { name: 'Disarmed', via: 'weapon' }];
    const out = F.favoritesFirst(twice, ['Disarmed']);
    assert.deepEqual(out.map((e) => e.name + (e.via ? ':' + e.via : '')), ['Disarmed:attribute', 'Disarmed:weapon', 'Blinded', 'Knockdown']);
  });

  test('returns a new array, passes entries through and survives bad input', () => {
    const out = F.favoritesFirst(list, ['Heal']);
    assert.notEqual(out, list);
    assert.equal(out[0], list[2]);
    assert.equal(names(list), 'Barrier,Haste,Heal,Teleport');
    assert.deepEqual(F.favoritesFirst(undefined, ['Heal']), []);
    assert.deepEqual(F.favoritesFirst([null, { name: 'Heal' }], ['Heal']), [{ name: 'Heal' }]);
  });

  test('countIn counts the favourites among the entries', () => {
    assert.equal(F.countIn(list, ['Heal', 'Haste', 'Stunned']), 2);
    assert.equal(F.countIn(list, []), 0);
    assert.equal(F.countIn(undefined, ['Heal']), 0);
  });
});
