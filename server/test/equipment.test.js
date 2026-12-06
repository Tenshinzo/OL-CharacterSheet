// Unit tests for client/equipment.js: the equipment logic shared by the
// character sheet and the GM's party overview. No browser or database needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import E from '../../client/equipment.js';

const item = (extra = {}) => ({ id: 'i1', name: 'Rope', type: 'item', quantity: 1, equipped: false, effects: '', universalProperties: [], ...extra });

describe('icons and colours', () => {
  test('every icon has a unique key, a Font Awesome class and a label', () => {
    assert.equal(new Set(E.ICONS.map((i) => i.key)).size, E.ICONS.length);
    for (const i of E.ICONS) {
      assert.match(i.key, /^[a-z]+$/);
      assert.match(i.icon, /^fa-[a-z0-9-]+$/);
      assert.ok(i.label.length > 0);
    }
  });

  test('an entry without an icon gets the default of its type', () => {
    assert.equal(E.iconOf(item({ type: 'weapon' })).key, 'weapon');
    assert.equal(E.iconOf(item({ type: 'armor' })).key, 'armor');
    assert.equal(E.iconOf(item({ type: 'item' })).key, 'item');
    assert.equal(E.iconOf(item({ type: 'item', icon: '' })).key, 'item');
    assert.equal(E.iconOf(undefined).key, 'item');
  });

  test('a chosen icon wins over the type; an unknown one falls back', () => {
    assert.equal(E.iconOf(item({ type: 'weapon', icon: 'potion' })).key, 'potion');
    assert.equal(E.iconOf(item({ type: 'armor', icon: 'unicorn' })).key, 'armor');
  });

  test('colour is one of the known colours, plain otherwise', () => {
    assert.equal(E.colorOf(item({ color: 'red' })), 'red');
    assert.equal(E.colorOf(item({ color: 'pink' })), 'plain');
    assert.equal(E.colorOf(item()), 'plain');
    assert.equal(E.COLORS[0], 'plain');
  });
});

describe('equipable and expendable', () => {
  test('weapons and armor can always be equipped', () => {
    assert.equal(E.isEquipable(item({ type: 'weapon' })), true);
    assert.equal(E.isEquipable(item({ type: 'armor', equipable: false })), true);
  });

  test('an item can be equipped only when it is marked equipable', () => {
    assert.equal(E.isEquipable(item()), false);
    assert.equal(E.isEquipable(item({ equipable: true })), true);
    assert.equal(E.isEquipable(item({ equipable: 'yes' })), false);
  });

  test('expendable is the universal property of that name', () => {
    assert.equal(E.isExpendable(item()), false);
    assert.equal(E.isExpendable(item({ universalProperties: ['area', 'expendable'] })), true);
    assert.equal(E.isExpendable({}), false);
  });

  test('quick actions: equip button for equipable entries, +/- for expendable ones', () => {
    assert.deepEqual(E.quickActions(item()), { equip: false, quantity: false });
    assert.deepEqual(E.quickActions(item({ type: 'weapon' })), { equip: true, quantity: false });
    assert.deepEqual(E.quickActions(item({ universalProperties: ['expendable'] })), { equip: false, quantity: true });
    assert.deepEqual(E.quickActions(item({ equipable: true, universalProperties: ['expendable'] })), { equip: true, quantity: true });
  });

  test('an equipped entry can always be unequipped, even if it is not equipable', () => {
    assert.equal(E.quickActions(item({ equipped: true })).equip, true);
  });
});

describe('quantity', () => {
  test('missing or invalid quantity counts as one; zero stays zero', () => {
    assert.equal(E.quantityOf(item({ quantity: undefined })), 1);
    assert.equal(E.quantityOf(item({ quantity: 'abc' })), 1);
    assert.equal(E.quantityOf(item({ quantity: 0 })), 0);
    assert.equal(E.quantityOf(item({ quantity: 3.9 })), 3);
    assert.equal(E.quantityOf(item({ quantity: -4 })), 0);
  });

  test('plus and minus change the quantity by one', () => {
    assert.equal(E.adjustQuantity(item({ quantity: 3 }), 1), 4);
    assert.equal(E.adjustQuantity(item({ quantity: 3 }), -1), 2);
  });

  test('never below zero and never above the maximum', () => {
    assert.equal(E.adjustQuantity(item({ quantity: 0 }), -1), 0);
    assert.equal(E.adjustQuantity(item({ quantity: 1 }), -5), 0);
    assert.equal(E.adjustQuantity(item({ quantity: E.MAX_QUANTITY }), 1), E.MAX_QUANTITY);
  });

  test('an invalid step changes nothing', () => {
    assert.equal(E.adjustQuantity(item({ quantity: 3 }), 'x'), 3);
    assert.equal(E.adjustQuantity(item({ quantity: 3 }), undefined), 3);
  });
});

describe('migration of older entries', () => {
  test('consumable becomes expendable', () => {
    const potion = item({ universalProperties: ['consumable', 'area'] });
    assert.equal(E.migrateItem(potion), true);
    assert.deepEqual(potion.universalProperties, ['area', 'expendable']);
  });

  test('consumable and expendable together leave one expendable', () => {
    const potion = item({ universalProperties: ['consumable', 'expendable'] });
    E.migrateItem(potion);
    assert.deepEqual(potion.universalProperties, ['expendable']);
  });

  test('an older item that is equipped stays equipable, the others do not', () => {
    const worn = item({ equipped: true });
    const carried = item({ equipped: false });
    E.migrateItem(worn);
    E.migrateItem(carried);
    assert.equal(worn.equipable, true);
    assert.equal(carried.equipable, false);
  });

  test('weapons and armor get no equipable flag; a set flag is kept', () => {
    const sword = item({ type: 'weapon' });
    assert.equal(E.migrateItem(sword), false);
    assert.equal('equipable' in sword, false);
    const ring = item({ equipable: true });
    assert.equal(E.migrateItem(ring), false);
    assert.equal(ring.equipable, true);
  });

  test('migrating twice changes nothing the second time', () => {
    const list = [item({ universalProperties: ['consumable'] }), item({ id: 'i2', type: 'weapon' })];
    assert.equal(E.migrateEquipment(list), true);
    assert.equal(E.migrateEquipment(list), false);
  });

  test('survives missing lists and broken entries', () => {
    assert.equal(E.migrateEquipment(undefined), false);
    assert.equal(E.migrateEquipment([null, 'x', {}]), false);
  });
});

describe('summary and search', () => {
  const sword = item({
    id: 'w1', name: 'Giant\'s Bane', type: 'weapon', wealthLevel: 4, weaponCategory: 'two-handed-melee',
    properties: ['forceful', 'deadly', 'delayedReady'], deadlyValue: 2,
    universalProperties: ['slaying', 'potent', 'area'], slayingType: 'giants', areaSize: "10' cube",
    banes: ['Knockdown'], effects: 'Hums near large creatures.',
  });

  test('summary lists the facts as plain text', () => {
    assert.deepEqual(E.summary(sword), ['WL 4', 'Two handed melee', 'Forceful', 'Deadly 2', 'Delayed Ready', 'Slaying (giants)', 'Potent', "Area (10' cube)", 'Knockdown']);
    assert.deepEqual(E.summary(item()), []);
    assert.deepEqual(E.summary(undefined), []);
  });

  test('armor shows its defense, ranged weapons their range', () => {
    assert.deepEqual(E.summary(item({ type: 'armor', armorDefense: 2, wealthLevel: 3 })), ['WL 3', 'Armor +2']);
    assert.deepEqual(E.summary(item({ type: 'weapon', rangeIncrement: 'long', properties: ['precise'] })), ['Long ranged', 'Precise']);
  });

  test('an empty search matches everything', () => {
    assert.equal(E.matches(sword, ''), true);
    assert.equal(E.matches(sword, '   '), true);
    assert.equal(E.matches(sword, undefined), true);
  });

  test('search looks at name, type, description and facts, ignoring case', () => {
    assert.equal(E.matches(sword, 'giant'), true);
    assert.equal(E.matches(sword, 'WEAPON'), true);
    assert.equal(E.matches(sword, 'hums'), true);
    assert.equal(E.matches(sword, 'slaying'), true);
    assert.equal(E.matches(sword, 'knockdown'), true);
    assert.equal(E.matches(sword, 'potion'), false);
  });

  test('every word of the search must match', () => {
    assert.equal(E.matches(sword, 'bane deadly'), true);
    assert.equal(E.matches(sword, 'bane potion'), false);
  });

  test('"equipped" finds equipped entries', () => {
    assert.equal(E.matches(item({ equipped: true }), 'equipped'), true);
    assert.equal(E.matches(item({ equipped: false }), 'equipped'), false);
  });
});

describe('sorting by drag and drop', () => {
  const list = () => ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (l) => l.map((e) => e.id).join('');

  test('drop before another entry', () => {
    assert.equal(ids(E.reorder(list(), 'd', 'b', false)), 'adbc');
    assert.equal(ids(E.reorder(list(), 'a', 'c', false)), 'bacd');
  });

  test('drop after another entry', () => {
    assert.equal(ids(E.reorder(list(), 'a', 'c', true)), 'bcad');
    assert.equal(ids(E.reorder(list(), 'a', 'd', true)), 'bcda');
    assert.equal(ids(E.reorder(list(), 'd', 'a', true)), 'adbc');
  });

  test('dropping an entry where it already is keeps the order', () => {
    assert.equal(ids(E.reorder(list(), 'b', 'c', false)), 'abcd');
    assert.equal(ids(E.reorder(list(), 'b', 'a', true)), 'abcd');
    assert.equal(ids(E.reorder(list(), 'b', 'b', true)), 'abcd');
  });

  test('unknown ids change nothing, and the input is not modified', () => {
    const original = list();
    assert.equal(ids(E.reorder(original, 'x', 'b', false)), 'abcd');
    assert.equal(ids(E.reorder(original, 'a', 'x', false)), 'abcd');
    E.reorder(original, 'd', 'a', false);
    assert.equal(ids(original), 'abcd');
    assert.deepEqual(E.reorder(undefined, 'a', 'b', false), []);
  });
});

describe('party overview for the GM', () => {
  const vera = { id: 'c1', name: 'Vera', wealthScore: 3, companions: [{ characterId: 'c3' }], alternateForms: [{ characterId: 'c2' }],
    equipment: [item({ id: 'a', name: 'Rope' }), item({ id: 'b', name: 'Longsword', type: 'weapon', equipped: true }), item({ id: 'c', name: 'Torch' }), item({ id: 'd', name: 'Chainmail', type: 'armor', equipped: true })] };
  const dragonForm = { id: 'c2', name: 'Vera (dragon)', isAlternateForm: true, primaryCharacterId: 'c1', equipment: vera.equipment };
  const wolf = { id: 'c3', name: 'Ash', isCompanion: true, equipment: [item({ id: 'e', name: 'Collar', equipped: true })] };
  const bren = { id: 'c4', name: 'Bren', equipment: [] };
  const stranger = { id: 'c9', name: 'Not in the group', equipment: [item({ id: 'z' })] };
  const all = [vera, dragonForm, wolf, bren, stranger];
  const members = [{ id: 'c1', ownerName: 'Anna' }, { id: 'c4', ownerName: 'Ben' }];

  test('lists the group\'s characters with their owner, in group order', () => {
    const rows = E.partyEquipment(all, members);
    assert.deepEqual(rows.map((r) => [r.name, r.ownerName, r.companionOf]), [['Vera', 'Anna', ''], ['Ash', 'Anna', 'Vera'], ['Bren', 'Ben', '']]);
  });

  test('alternate forms and characters outside the group are left out', () => {
    const names = E.partyEquipment(all, members).map((r) => r.name);
    assert.equal(names.includes('Vera (dragon)'), false);
    assert.equal(names.includes('Not in the group'), false);
  });

  test('equipped entries come first, the rest keeps its order', () => {
    const [row] = E.partyEquipment(all, members);
    assert.deepEqual(row.items.map((e) => e.name), ['Longsword', 'Chainmail', 'Rope', 'Torch']);
    assert.equal(row.equippedCount, 2);
    assert.equal(row.wealthScore, 3);
  });

  test('a character without equipment has an empty list', () => {
    const rows = E.partyEquipment(all, members);
    assert.deepEqual(rows[2].items, []);
    assert.equal(rows[2].equippedCount, 0);
  });

  test('a member whose character is not loaded is skipped', () => {
    assert.deepEqual(E.partyEquipment(all, [{ id: 'missing', ownerName: 'X' }]), []);
    assert.deepEqual(E.partyEquipment(undefined, members), []);
    assert.deepEqual(E.partyEquipment(all, undefined), []);
  });

  test('does not change the characters it is given', () => {
    const before = vera.equipment.map((e) => e.id).join('');
    E.partyEquipment(all, members);
    assert.equal(vera.equipment.map((e) => e.id).join(''), before);
  });
});
