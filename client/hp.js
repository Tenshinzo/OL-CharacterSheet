/**
 * OLHitPoints – the Open Legend hit point rules as pure functions (no DOM).
 * script.js uses it for everything that changes HP; server/test/hp.test.js
 * tests it under Node, which is why it also exports through module.exports.
 *
 * Rules (openlegendrpg.com, core rules chapters 1 and 7):
 *  - Hit points = 2 x (Fortitude + Presence + Will) + 10; Tough as Nails adds
 *    5 per tier.
 *  - Damage reduces HP, healing raises it. HP cannot drop below zero (at zero
 *    you are unconscious) and cannot rise above the maximum.
 *  - An attack that meets or exceeds the defense deals roll - defense damage,
 *    but at least 3.
 *  - Ten minutes of rest after combat return HP to the maximum.
 *  - Lethal damage lowers the maximum (and with it the current HP). It cannot
 *    exceed the full maximum; at that point the creature is unconscious until
 *    it heals at least 1 lethal damage. Normal healing and resting do not
 *    remove it; it heals at Fortitude (minimum 1) per day, plus a healer's
 *    Creation, Presence or Learning score.
 *  - Changing form: the damage suffered stays and is subtracted from the new
 *    maximum; if that would leave less than 1 HP, HP becomes 1.
 *
 * A character stores two counters, shared by all its forms:
 *   totalDamageTaken  normal damage suffered and not yet healed
 *   lethalDamage      lethal damage suffered and not yet healed
 * and three derived numbers that are recomputed from them:
 *   baseMaxHP (from attributes and feats), maxHP = baseMaxHP - lethalDamage,
 *   currentHP = maxHP - totalDamageTaken (never below 0).
 *
 * Every function takes a plain state { baseMaxHP, totalDamageTaken,
 * lethalDamage } (a character object works) and returns a new, complete state;
 * nothing is mutated. Use assign() to write a state back to a character.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OLHitPoints = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIN_ATTACK_DAMAGE = 3;

    // Whole number >= 0 from user input or stored data; anything else is 0.
    function toAmount(value) {
        const n = typeof value === 'number' ? value : parseInt(String(value == null ? '' : value).trim(), 10);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    // Maximum hit points before lethal damage.
    function baseMaxHP(input) {
        const i = input || {};
        return 10 + 2 * (toAmount(i.fortitude) + toAmount(i.presence) + toAmount(i.will)) +
            5 * toAmount(i.toughAsNailsTier) + toAmount(i.customBuff);
    }

    // Complete state from the stored counters. Lethal damage is capped at the
    // base maximum. totalDamageTaken is kept as stored: another form with more
    // hit points may have suffered more damage than this form can show.
    function derive(state) {
        const s = state || {};
        const base = toAmount(s.baseMaxHP);
        const lethal = Math.min(toAmount(s.lethalDamage), base);
        const max = base - lethal;
        const damage = toAmount(s.totalDamageTaken);
        return {
            baseMaxHP: base,
            lethalDamage: lethal,
            maxHP: max,
            totalDamageTaken: damage,
            currentHP: Math.max(0, max - damage),
        };
    }

    // Like derive(), with the damage limited to what this form can lose. Every
    // change starts from here, so HP never counts below zero.
    function settle(state) {
        const s = derive(state);
        s.totalDamageTaken = Math.min(s.totalDamageTaken, s.maxHP);
        s.currentHP = s.maxHP - s.totalDamageTaken;
        return s;
    }

    function applyDamage(state, amount) {
        const s = settle(state);
        const applied = Math.min(toAmount(amount), s.currentHP);
        s.totalDamageTaken += applied;
        s.currentHP -= applied;
        return { state: s, applied };
    }

    // Normal healing: up to the current maximum, never touches lethal damage.
    function applyHealing(state, amount) {
        const s = settle(state);
        const applied = Math.min(toAmount(amount), s.totalDamageTaken);
        s.totalDamageTaken -= applied;
        s.currentHP += applied;
        return { state: s, applied };
    }

    // Lethal damage lowers the maximum and the current HP by the same amount.
    function applyLethalDamage(state, amount) {
        const before = settle(state);
        const applied = Math.min(toAmount(amount), before.baseMaxHP - before.lethalDamage);
        const s = settle({
            baseMaxHP: before.baseMaxHP,
            lethalDamage: before.lethalDamage + applied,
            totalDamageTaken: before.totalDamageTaken,
        });
        return { state: s, applied };
    }

    // Healing lethal damage gives back the maximum and the hit points it took.
    function healLethalDamage(state, amount) {
        const before = settle(state);
        const applied = Math.min(toAmount(amount), before.lethalDamage);
        const s = settle({
            baseMaxHP: before.baseMaxHP,
            lethalDamage: before.lethalDamage - applied,
            totalDamageTaken: before.totalDamageTaken,
        });
        return { state: s, applied };
    }

    // Ten minutes of rest: back to the maximum; lethal damage stays.
    function rest(state) {
        const before = settle(state);
        const s = settle({ baseMaxHP: before.baseMaxHP, lethalDamage: before.lethalDamage, totalDamageTaken: 0 });
        return { state: s, applied: before.totalDamageTaken };
    }

    function clearLethalDamage(state) {
        return healLethalDamage(state, derive(state).lethalDamage);
    }

    // Lethal damage healed per day of rest.
    function lethalHealingPerDay(fortitude, attendantScore) {
        return Math.max(1, toAmount(fortitude)) + toAmount(attendantScore);
    }

    // Damage of an attack roll against a defense; 0 means the attack missed.
    function attackDamage(attackRoll, defense) {
        const roll = toAmount(attackRoll);
        const def = toAmount(defense);
        if (roll <= 0 || roll < def) return 0;
        return Math.max(MIN_ATTACK_DAMAGE, roll - def);
    }

    // Damage left after the target defends against an attack (defend action).
    // A defend roll replaces the defense only when it is higher. With the
    // attack roll known, the attack is simply re-checked against the new
    // defense (a hit still deals at least 3). Without it (the GM entered a
    // plain damage number), the damage drops by how far the roll beats the
    // defense: damage - (defenseRoll - defense), never below 0.
    function defendedDamage({ damage, defense, defenseRoll, attackRoll } = {}) {
        const dmg = toAmount(damage);
        const def = toAmount(defense);
        const roll = toAmount(defenseRoll);
        if (roll <= def) return dmg;
        if (toAmount(attackRoll) > 0) return attackDamage(attackRoll, roll);
        return Math.max(0, dmg - (roll - def));
    }

    // State of the form a character changes into. `from` is the form it leaves,
    // `targetBaseMaxHP` the base maximum of the new form. A conscious character
    // keeps at least 1 HP; an unconscious one stays at 0.
    function changeForm(from, targetBaseMaxHP) {
        const source = derive(from);
        const target = derive({
            baseMaxHP: targetBaseMaxHP,
            lethalDamage: source.lethalDamage,
            totalDamageTaken: source.totalDamageTaken,
        });
        if (source.currentHP >= 1 && target.currentHP < 1 && target.maxHP >= 1) {
            target.totalDamageTaken = target.maxHP - 1;
            target.currentHP = 1;
        }
        return target;
    }

    function isUnconscious(state) {
        return derive(state).currentHP <= 0;
    }

    // Widths of the three health bar segments in percent of the base maximum.
    function barSegments(state) {
        const s = derive(state);
        if (s.baseMaxHP <= 0) return { current: 0, missing: 0, lethal: 0 };
        const pct = (n) => Math.round((n / s.baseMaxHP) * 10000) / 100;
        const current = pct(s.currentHP);
        const lethal = pct(s.lethalDamage);
        return { current, lethal, missing: Math.max(0, Math.round((100 - current - lethal) * 100) / 100) };
    }

    // Write a state onto a character object (the five stored HP fields).
    function assign(character, state) {
        character.baseMaxHP = state.baseMaxHP;
        character.lethalDamage = state.lethalDamage;
        character.maxHP = state.maxHP;
        character.totalDamageTaken = state.totalDamageTaken;
        character.currentHP = state.currentHP;
        return character;
    }

    return {
        MIN_ATTACK_DAMAGE,
        toAmount,
        baseMaxHP,
        derive,
        settle,
        applyDamage,
        applyHealing,
        applyLethalDamage,
        healLethalDamage,
        rest,
        clearLethalDamage,
        lethalHealingPerDay,
        attackDamage,
        defendedDamage,
        changeForm,
        isUnconscious,
        barSegments,
        assign,
    };
});
