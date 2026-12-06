// Unit tests for the Open Legend hit point rules in client/hp.js.
// Pure functions: no server and no database needed.
// Rule source: https://openlegendrpg.com/core-rules/combat/ ("Damage and
// Healing", "Lethal Damage") and .../core-rules/character-creation/.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import HP from '../../client/hp.js';

const fresh = (baseMaxHP, extra = {}) => HP.derive({ baseMaxHP, totalDamageTaken: 0, lethalDamage: 0, ...extra });
const hp = (state) => `${state.currentHP}/${state.maxHP}`;

describe('maximum hit points', () => {
  test('2 x (Fortitude + Presence + Will) + 10', () => {
    assert.equal(HP.baseMaxHP({ fortitude: 0, presence: 0, will: 0 }), 10);
    assert.equal(HP.baseMaxHP({ fortitude: 3, presence: 0, will: 3 }), 22);
    // Rulebook archetype: Fortitude 4, Will 3, Presence 3 -> 30 hit points
    assert.equal(HP.baseMaxHP({ fortitude: 4, presence: 3, will: 3 }), 30);
  });

  test('raising one of the three attributes by one gives 2 hit points', () => {
    const before = HP.baseMaxHP({ fortitude: 2, presence: 1, will: 1 });
    assert.equal(HP.baseMaxHP({ fortitude: 3, presence: 1, will: 1 }) - before, 2);
  });

  test('Tough as Nails adds 5 per tier, the custom buff is added on top', () => {
    assert.equal(HP.baseMaxHP({ fortitude: 3, presence: 0, will: 3, toughAsNailsTier: 1 }), 27);
    assert.equal(HP.baseMaxHP({ fortitude: 3, presence: 0, will: 3, toughAsNailsTier: 2 }), 32);
    assert.equal(HP.baseMaxHP({ fortitude: 3, presence: 0, will: 3, toughAsNailsTier: 2, customBuff: 4 }), 36);
  });

  test('missing or invalid input counts as zero', () => {
    assert.equal(HP.baseMaxHP(), 10);
    assert.equal(HP.baseMaxHP({ fortitude: 'x', presence: null, will: -3, customBuff: -5 }), 10);
  });
});

describe('amount parsing', () => {
  test('accepts whole numbers greater than zero', () => {
    assert.equal(HP.toAmount(7), 7);
    assert.equal(HP.toAmount('12'), 12);
    assert.equal(HP.toAmount(' 4 '), 4);
    assert.equal(HP.toAmount(3.9), 3);
  });

  test('everything else is zero', () => {
    for (const bad of [0, -5, '-5', '', 'abc', null, undefined, NaN, Infinity]) {
      assert.equal(HP.toAmount(bad), 0, String(bad));
    }
  });
});

describe('damage', () => {
  test('reduces hit points', () => {
    const { state, applied } = HP.applyDamage(fresh(22), 8);
    assert.equal(hp(state), '14/22');
    assert.equal(applied, 8);
    assert.equal(state.totalDamageTaken, 8);
  });

  test('hit points cannot be reduced below zero', () => {
    const { state, applied } = HP.applyDamage(fresh(22, { totalDamageTaken: 17 }), 50);
    assert.equal(hp(state), '0/22');
    assert.equal(applied, 5);
    assert.equal(state.totalDamageTaken, 22, 'excess damage is not recorded');
    assert.equal(HP.isUnconscious(state), true);
  });

  test('healing after overkill starts from zero, not from a hidden deficit', () => {
    const down = HP.applyDamage(fresh(22), 500).state;
    const healed = HP.applyHealing(down, 6).state;
    assert.equal(hp(healed), '6/22');
    assert.equal(HP.isUnconscious(healed), false);
  });

  test('a negative or empty amount changes nothing', () => {
    for (const bad of [-10, '-10', '', 0, 'abc']) {
      const { state, applied } = HP.applyDamage(fresh(22, { totalDamageTaken: 5 }), bad);
      assert.equal(hp(state), '17/22', String(bad));
      assert.equal(applied, 0);
    }
  });

  test('does not mutate the state it is given', () => {
    const start = fresh(22);
    HP.applyDamage(start, 8);
    assert.equal(hp(start), '22/22');
  });
});

describe('healing', () => {
  test('raises hit points', () => {
    const { state, applied } = HP.applyHealing(fresh(22, { totalDamageTaken: 10 }), 4);
    assert.equal(hp(state), '16/22');
    assert.equal(applied, 4);
  });

  test('cannot exceed the maximum', () => {
    const { state, applied } = HP.applyHealing(fresh(22, { totalDamageTaken: 3 }), 10);
    assert.equal(hp(state), '22/22');
    assert.equal(applied, 3);
    assert.equal(state.totalDamageTaken, 0);
  });

  test('a negative amount is not damage', () => {
    const { state, applied } = HP.applyHealing(fresh(22, { totalDamageTaken: 3 }), -10);
    assert.equal(hp(state), '19/22');
    assert.equal(applied, 0);
  });

  test('does not heal lethal damage', () => {
    const hurt = fresh(22, { lethalDamage: 8, totalDamageTaken: 4 });
    const { state, applied } = HP.applyHealing(hurt, 100);
    assert.equal(hp(state), '14/14');
    assert.equal(applied, 4);
    assert.equal(state.lethalDamage, 8);
  });

  test('healing above zero brings back consciousness', () => {
    const down = HP.applyDamage(fresh(10), 10).state;
    assert.equal(HP.isUnconscious(down), true);
    assert.equal(HP.isUnconscious(HP.applyHealing(down, 1).state), false);
  });
});

describe('resting', () => {
  test('ten minutes of rest return hit points to the maximum', () => {
    const { state, applied } = HP.rest(fresh(22, { totalDamageTaken: 15 }));
    assert.equal(hp(state), '22/22');
    assert.equal(applied, 15);
  });

  test('rest does not remove lethal damage', () => {
    const { state } = HP.rest(fresh(22, { lethalDamage: 8, totalDamageTaken: 10 }));
    assert.equal(hp(state), '14/14');
    assert.equal(state.lethalDamage, 8);
  });
});

describe('lethal damage', () => {
  test('rulebook example: 22 HP, 8 lethal damage -> 14 current, 14 maximum', () => {
    const { state, applied } = HP.applyLethalDamage(fresh(22), 8);
    assert.equal(hp(state), '14/14');
    assert.equal(state.baseMaxHP, 22);
    assert.equal(state.lethalDamage, 8);
    assert.equal(applied, 8);
  });

  test('also lowers the hit points of an already wounded character', () => {
    const { state } = HP.applyLethalDamage(fresh(22, { totalDamageTaken: 10 }), 8);
    assert.equal(hp(state), '4/14');
  });

  test('hit points stop at zero when lethal damage exceeds what is left', () => {
    const { state } = HP.applyLethalDamage(fresh(22, { totalDamageTaken: 17 }), 8);
    assert.equal(hp(state), '0/14');
    assert.equal(state.totalDamageTaken, 14);
    // and resting afterwards restores only up to the reduced maximum
    assert.equal(hp(HP.rest(state).state), '14/14');
  });

  test('cannot exceed the maximum hit points; at the maximum the creature is unconscious', () => {
    const { state, applied } = HP.applyLethalDamage(fresh(22, { lethalDamage: 20 }), 10);
    assert.equal(state.lethalDamage, 22);
    assert.equal(applied, 2);
    assert.equal(hp(state), '0/0');
    assert.equal(HP.isUnconscious(state), true);
    // normal healing and rest do not help
    assert.equal(hp(HP.applyHealing(state, 10).state), '0/0');
    assert.equal(hp(HP.rest(state).state), '0/0');
  });

  test('healing 1 lethal damage ends that unconsciousness', () => {
    const maxed = HP.applyLethalDamage(fresh(22), 22).state;
    const { state } = HP.healLethalDamage(maxed, 1);
    assert.equal(hp(state), '1/1');
    assert.equal(HP.isUnconscious(state), false);
  });

  test('healing lethal damage gives back maximum and current hit points', () => {
    const hurt = HP.applyLethalDamage(fresh(22, { totalDamageTaken: 4 }), 8).state;
    assert.equal(hp(hurt), '10/14');
    const { state, applied } = HP.healLethalDamage(hurt, 5);
    assert.equal(hp(state), '15/19');
    assert.equal(applied, 5);
    assert.equal(state.totalDamageTaken, 4, 'normal damage is untouched');
  });

  test('cannot heal more lethal damage than there is', () => {
    const { state, applied } = HP.healLethalDamage(fresh(22, { lethalDamage: 3 }), 10);
    assert.equal(applied, 3);
    assert.equal(hp(state), '22/22');
  });

  test('clearLethalDamage removes all of it', () => {
    const { state, applied } = HP.clearLethalDamage(fresh(22, { lethalDamage: 9, totalDamageTaken: 2 }));
    assert.equal(applied, 9);
    assert.equal(hp(state), '20/22');
  });

  test('stored lethal damage above the maximum is capped', () => {
    const state = HP.derive({ baseMaxHP: 22, lethalDamage: 40, totalDamageTaken: 0 });
    assert.equal(state.lethalDamage, 22);
    assert.equal(hp(state), '0/0');
  });

  test('heals at Fortitude per day (minimum 1), plus the healer\'s score', () => {
    assert.equal(HP.lethalHealingPerDay(4), 4);
    assert.equal(HP.lethalHealingPerDay(0), 1);
    assert.equal(HP.lethalHealingPerDay(undefined), 1);
    // Rulebook example: Fortitude 4 with a physician of Learning 8 -> 12 per day
    assert.equal(HP.lethalHealingPerDay(4, 8), 12);
  });
});

describe('attack damage', () => {
  test('attack roll minus defense', () => {
    assert.equal(HP.attackDamage(22, 13), 9); // rulebook finishing blow example
    assert.equal(HP.attackDamage(30, 15), 15);
  });

  test('meeting or barely exceeding the defense deals at least 3 damage', () => {
    assert.equal(HP.attackDamage(15, 15), 3);
    assert.equal(HP.attackDamage(16, 15), 3);
    assert.equal(HP.attackDamage(18, 15), 3);
    assert.equal(HP.attackDamage(19, 15), 4);
  });

  test('a roll below the defense deals no damage', () => {
    assert.equal(HP.attackDamage(14, 15), 0);
    assert.equal(HP.attackDamage(0, 15), 0);
    assert.equal(HP.attackDamage('', 15), 0);
  });
});

describe('changing form', () => {
  test('rulebook example: 10 damage taken with 28 max leaves 10 of 20', () => {
    const dragon = HP.applyDamage(fresh(28), 10).state;
    assert.equal(hp(dragon), '18/28');
    const human = HP.changeForm(dragon, 20);
    assert.equal(hp(human), '10/20');
    assert.equal(human.totalDamageTaken, 10);
  });

  test('a form with more hit points keeps the same damage', () => {
    const human = HP.applyDamage(fresh(20), 10).state;
    assert.equal(hp(HP.changeForm(human, 28)), '18/28');
  });

  test('a conscious character keeps at least 1 hit point', () => {
    const dragon = HP.applyDamage(fresh(28), 25).state;
    assert.equal(hp(dragon), '3/28');
    const human = HP.changeForm(dragon, 20);
    assert.equal(hp(human), '1/20');
    assert.equal(human.totalDamageTaken, 19);
  });

  test('the 1 HP floor applies only to a conscious character', () => {
    const down = HP.applyDamage(fresh(20), 20).state;
    assert.equal(hp(HP.changeForm(down, 28)), '8/28', 'more hit points in the new form');
    const downBig = HP.applyDamage(fresh(28), 28).state;
    assert.equal(hp(HP.changeForm(downBig, 20)), '0/20');
  });

  test('lethal damage is carried over', () => {
    const hurt = HP.applyLethalDamage(fresh(28), 6).state;
    const other = HP.changeForm(hurt, 20);
    assert.equal(other.lethalDamage, 6);
    assert.equal(hp(other), '14/14');
  });
});

describe('derived state and display', () => {
  test('derive keeps damage another form suffered, settle limits it to this form', () => {
    const raw = HP.derive({ baseMaxHP: 20, totalDamageTaken: 25, lethalDamage: 0 });
    assert.equal(hp(raw), '0/20');
    assert.equal(raw.totalDamageTaken, 25);
    assert.equal(HP.settle(raw).totalDamageTaken, 20);
  });

  test('a new maximum keeps the damage taken', () => {
    const hurt = HP.applyDamage(fresh(22), 10).state;
    assert.equal(hp(HP.derive({ ...hurt, baseMaxHP: 24 })), '14/24');
    assert.equal(hp(HP.derive({ ...hurt, baseMaxHP: 20 })), '10/20');
  });

  test('missing fields are treated as zero', () => {
    assert.deepEqual(HP.derive({}), { baseMaxHP: 0, lethalDamage: 0, maxHP: 0, totalDamageTaken: 0, currentHP: 0 });
    assert.equal(hp(HP.derive({ baseMaxHP: 22 })), '22/22');
  });

  test('assign writes all five fields to a character', () => {
    const character = { name: 'Trish', baseMaxHP: 22, maxHP: 22, currentHP: 22, totalDamageTaken: 0, lethalDamage: 0 };
    HP.assign(character, HP.applyLethalDamage(character, 8).state);
    assert.deepEqual(character, { name: 'Trish', baseMaxHP: 22, maxHP: 14, currentHP: 14, totalDamageTaken: 0, lethalDamage: 8 });
  });

  test('health bar segments add up to 100 percent', () => {
    const seg = HP.barSegments({ baseMaxHP: 20, totalDamageTaken: 5, lethalDamage: 4 });
    assert.deepEqual(seg, { current: 55, lethal: 20, missing: 25 });
    const odd = HP.barSegments({ baseMaxHP: 22, totalDamageTaken: 7, lethalDamage: 3 });
    assert.ok(Math.abs(odd.current + odd.lethal + odd.missing - 100) < 0.02);
  });

  test('health bar segments survive a zero maximum', () => {
    assert.deepEqual(HP.barSegments({ baseMaxHP: 0 }), { current: 0, missing: 0, lethal: 0 });
    assert.deepEqual(HP.barSegments({}), { current: 0, missing: 0, lethal: 0 });
  });
});

describe('a fight from start to finish', () => {
  test('damage, lethal damage, healing, rest and recovery', () => {
    let s = fresh(HP.baseMaxHP({ fortitude: 3, presence: 0, will: 3 }));
    assert.equal(hp(s), '22/22');
    s = HP.applyDamage(s, HP.attackDamage(21, 14)).state;
    assert.equal(hp(s), '15/22');
    s = HP.applyLethalDamage(s, 8).state;
    assert.equal(hp(s), '7/14');
    s = HP.applyDamage(s, 30).state;
    assert.equal(hp(s), '0/14');
    s = HP.applyHealing(s, 5).state;
    assert.equal(hp(s), '5/14');
    s = HP.rest(s).state;
    assert.equal(hp(s), '14/14');
    s = HP.healLethalDamage(s, HP.lethalHealingPerDay(3)).state;
    assert.equal(hp(s), '17/17');
    s = HP.clearLethalDamage(s).state;
    assert.equal(hp(s), '22/22');
    assert.deepEqual(s, fresh(22));
  });
});

test('defendedDamage: a defend roll only counts when it beats the defense', () => {
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 0 }), 12);
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 15 }), 12);
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 10, attackRoll: 27 }), 12);
});

test('defendedDamage without the attack roll: damage - (roll - defense), not below 0', () => {
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 20 }), 7);
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 27 }), 0);
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 40 }), 0);
});

test('defendedDamage with the attack roll: the attack is checked against the new defense', () => {
    // attack 27 vs Guard 15 = 12 damage; defend 20 -> 7
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 20, attackRoll: 27 }), 7);
    // still a hit: at least 3
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 26, attackRoll: 27 }), 3);
    // defend roll above the attack: miss
    assert.equal(HP.defendedDamage({ damage: 12, defense: 15, defenseRoll: 28, attackRoll: 27 }), 0);
});
