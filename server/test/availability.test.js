// Unit tests for client/availability.js: one entry per bane, and which
// attributes make a boon or bane available (also through weapons).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import A from '../../client/availability.js';

const demoralized = { name: 'Demoralized', powerLevels: [3, 6, 8], attributes: ['agility', 'energy', 'entropy', 'influence', 'might', 'persuasion', 'presence'] };
const knockdown = { name: 'Knockdown', powerLevels: [1], attributes: ['agility', 'might', 'energy', 'movement'] };
const byAttribute = (bane, usable) => ({ ...bane, usableAttributes: usable });
const byWeapon = (bane, weapon, attributes) => ({ ...bane, id: 'weapon_x', weaponSource: weapon, weaponAttributes: attributes, isWeaponBased: true });
const scores = (map) => (attribute) => map[attribute] || 0;

describe('weapon attributes', () => {
  test('forceful attacks with Might, precise with Agility', () => {
    assert.deepEqual(A.weaponAttributes({ properties: ['forceful'] }), ['might']);
    assert.deepEqual(A.weaponAttributes({ properties: ['precise', 'swift'] }), ['agility']);
    assert.deepEqual(A.weaponAttributes({ properties: ['forceful', 'precise'] }), ['might', 'agility']);
  });

  test('a weapon without either has no attacking attribute', () => {
    assert.deepEqual(A.weaponAttributes({ properties: ['heavy'] }), []);
    assert.deepEqual(A.weaponAttributes({}), []);
    assert.deepEqual(A.weaponAttributes(undefined), []);
  });
});

describe('one entry per bane', () => {
  test('a bane available by an attribute and through a weapon becomes one entry', () => {
    const merged = A.mergeByName([byAttribute(demoralized, ['might']), byAttribute(knockdown, ['might']), byWeapon(demoralized, 'Chainsaw', ['might'])]);
    assert.deepEqual(merged.map((e) => e.name), ['Demoralized', 'Knockdown']);
    assert.deepEqual(merged[0].usableAttributes, ['might']);
    assert.deepEqual(merged[0].weaponSources, [{ name: 'Chainsaw', attributes: ['might'] }]);
    assert.equal(merged[0].isWeaponBased, false, 'also available without the weapon');
  });

  test('two weapons listing the same bane are both kept as sources', () => {
    const merged = A.mergeByName([byWeapon(knockdown, 'Club', ['might']), byWeapon(knockdown, 'Whip', ['agility'])]);
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0].weaponSources.map((s) => s.name), ['Club', 'Whip']);
    assert.equal(merged[0].isWeaponBased, true, 'only through weapons');
  });

  test('the order does not matter for the result', () => {
    const merged = A.mergeByName([byWeapon(demoralized, 'Chainsaw', ['might']), byAttribute(demoralized, ['energy'])]);
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0].usableAttributes, ['energy']);
    assert.equal(merged[0].isWeaponBased, false);
    assert.equal(merged[0].weaponSources.length, 1);
  });

  test('entries that are not duplicated pass through with empty lists added', () => {
    const [only] = A.mergeByName([byAttribute(knockdown, ['agility'])]);
    assert.equal(only.name, 'Knockdown');
    assert.deepEqual(only.weaponSources, []);
    assert.deepEqual(only.powerLevels, [1]);
  });

  test('keeps the order of first appearance and does not change the input', () => {
    const input = [byAttribute(knockdown, ['might']), byAttribute(demoralized, ['might']), byWeapon(knockdown, 'Club', ['might'])];
    const copy = JSON.stringify(input);
    assert.deepEqual(A.mergeByName(input).map((e) => e.name), ['Knockdown', 'Demoralized']);
    assert.equal(JSON.stringify(input), copy);
  });

  test('survives bad input', () => {
    assert.deepEqual(A.mergeByName(undefined), []);
    assert.deepEqual(A.mergeByName([null, {}, { name: '  ' }]), []);
  });
});

describe('attribute chips', () => {
  const show = (options) => options.map((o) => o.attribute + ':' + o.levels.join('/') + (o.weapons.length ? '@' + o.weapons.join('+') : ''));

  test('only attributes the character can invoke the entry with are listed', () => {
    const options = A.attributeOptions(byAttribute(demoralized, ['might']), scores({ might: 4, agility: 2, energy: 1 }));
    assert.deepEqual(show(options), ['might:3']);
  });

  test('each attribute carries the power levels its score reaches', () => {
    const options = A.attributeOptions(demoralized, scores({ might: 6, presence: 3, energy: 9 }));
    assert.deepEqual(show(options), ['energy:3/6/8', 'might:3/6', 'presence:3']);
  });

  test('ordered by the highest power level an attribute reaches', () => {
    const heal = { name: 'Heal', powerLevels: [1, 2, 3, 4, 5], attributes: ['creation', 'learning', 'logic', 'presence'] };
    assert.deepEqual(show(A.attributeOptions(heal, scores({ creation: 3, presence: 5, logic: 1 }))), ['presence:1/2/3/4/5', 'creation:1/2/3', 'logic:1']);
  });

  test('attributes that reach the same highest level are in alphabetical order', () => {
    // the bane lists them as agility, might, energy, movement
    const options = A.attributeOptions(knockdown, scores({ movement: 2, might: 4, energy: 1, agility: 1 }));
    assert.deepEqual(options.map((o) => o.attribute), ['agility', 'energy', 'might', 'movement']);
    // a higher level still wins over the alphabet
    const forced = { name: 'Forced Move', powerLevels: [2, 4, 6], attributes: ['agility', 'might', 'energy', 'movement'] };
    assert.deepEqual(show(A.attributeOptions(forced, scores({ movement: 6, might: 4, agility: 5, energy: 2 }))),
      ['movement:2/4/6', 'agility:2/4', 'might:2/4', 'energy:2']);
  });

  test('a weapon attribute is sorted the same way', () => {
    const [entry] = A.mergeByName([byAttribute(demoralized, ['presence']), byWeapon(demoralized, 'Chainsaw', ['might'])]);
    // might 5 reaches PL 6 through the weapon, presence 4 only PL 3
    assert.deepEqual(A.attributeOptions(entry, scores({ presence: 4, might: 5 })).map((o) => o.attribute), ['might', 'presence']);
    // both at PL 3: alphabetical
    assert.deepEqual(A.attributeOptions(entry, scores({ presence: 4, might: 2 })).map((o) => o.attribute), ['might', 'presence']);
    assert.deepEqual(A.attributeOptions(entry, scores({ presence: 4, agility: 3, might: 2 })).map((o) => o.attribute), ['agility', 'might', 'presence']);
  });

  test('the example from the request: Might by the character, Energy through a weapon, one entry', () => {
    const [entry] = A.mergeByName([byAttribute(demoralized, ['might']), byWeapon(demoralized, 'Arc Rifle', ['energy'])]);
    const options = A.attributeOptions(entry, scores({ might: 4, energy: 2 }));
    assert.deepEqual(show(options), ['energy:3@Arc Rifle', 'might:3']);
    assert.equal(options.find((o) => o.attribute === 'might').direct, true);
    assert.equal(options.find((o) => o.attribute === 'energy').direct, false);
  });

  test('through a weapon one power level less is required', () => {
    const [entry] = A.mergeByName([byWeapon(demoralized, 'Chainsaw', ['might'])]);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ might: 1 }))), []);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ might: 2 }))), ['might:3@Chainsaw']);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ might: 5 }))), ['might:3/6@Chainsaw']);
  });

  test('a power level 1 bane on a weapon works with any score', () => {
    const [entry] = A.mergeByName([byWeapon(knockdown, 'Club', ['might'])]);
    assert.deepEqual(show(A.attributeOptions(entry, scores({}))), ['might:1@Club']);
  });

  test('the weapon is named only when it adds a power level to the own score', () => {
    const [entry] = A.mergeByName([byAttribute(demoralized, ['might']), byWeapon(demoralized, 'Chainsaw', ['might'])]);
    // might 4: PL 3 by score, PL 3 through the weapon too -> nothing added
    assert.deepEqual(show(A.attributeOptions(entry, scores({ might: 4 }))), ['might:3']);
    // might 5: PL 3 by score, PL 6 only through the weapon
    assert.deepEqual(show(A.attributeOptions(entry, scores({ might: 5 }))), ['might:3/6@Chainsaw']);
  });

  test('the weapon only helps its own attacking attribute', () => {
    const [entry] = A.mergeByName([byAttribute(demoralized, ['energy']), byWeapon(demoralized, 'Chainsaw', ['might'])]);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ energy: 5 }))), ['energy:3']);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ energy: 5, might: 5 }))), ['might:3/6@Chainsaw', 'energy:3']);
  });

  test('a weapon attribute the bane does not list can still invoke it', () => {
    const charmed = { name: 'Charmed', powerLevels: [3], attributes: ['influence'] };
    const [entry] = A.mergeByName([byWeapon(charmed, 'Siren Blade', ['agility'])]);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ agility: 2 }))), ['agility:3@Siren Blade']);
    assert.deepEqual(show(A.attributeOptions(entry, scores({ agility: 9, influence: 0 }))), ['agility:3@Siren Blade']);
  });

  test('two weapons with the same attacking attribute are both named', () => {
    const [entry] = A.mergeByName([byWeapon(knockdown, 'Club', ['might']), byWeapon(knockdown, 'Maul', ['might'])]);
    assert.deepEqual(show(A.attributeOptions(entry, scores({}))), ['might:1@Club+Maul']);
  });

  test('no options without usable attributes or with bad input', () => {
    assert.deepEqual(A.attributeOptions(demoralized, scores({ might: 2 })), []);
    assert.deepEqual(A.attributeOptions({ name: 'X' }, scores({})), []);
    assert.deepEqual(A.attributeOptions(undefined, undefined), []);
  });
});

describe('the chosen chip', () => {
  const options = A.attributeOptions(demoralized, scores({ might: 6, presence: 3 }));

  test('the best attribute is shown until one is chosen', () => {
    assert.equal(A.chosenOption(options, undefined).attribute, 'might');
  });

  test('a chosen attribute is kept while it is an option', () => {
    assert.equal(A.chosenOption(options, 'presence').attribute, 'presence');
    assert.equal(A.chosenOption(options, 'Presence').attribute, 'presence');
    assert.deepEqual(A.chosenOption(options, 'presence').levels, [3]);
  });

  test('a choice that is no longer possible falls back to the best', () => {
    assert.equal(A.chosenOption(options, 'energy').attribute, 'might');
    assert.equal(A.chosenOption([], 'might'), null);
    assert.equal(A.chosenOption(undefined, 'might'), null);
  });
});

describe('power levels of an entry as a whole', () => {
  test('everything any usable attribute reaches', () => {
    assert.deepEqual(A.powerLevels(demoralized, scores({ might: 6, presence: 3 })), [3, 6]);
    assert.deepEqual(A.powerLevels(demoralized, scores({ might: 2 })), []);
  });

  test('includes what a weapon adds', () => {
    const [entry] = A.mergeByName([byAttribute(demoralized, ['energy']), byWeapon(demoralized, 'Chainsaw', ['might'])]);
    assert.deepEqual(A.powerLevels(entry, scores({ energy: 5 })), [3]);
    assert.deepEqual(A.powerLevels(entry, scores({ energy: 5, might: 5 })), [3, 6]);
  });
});
