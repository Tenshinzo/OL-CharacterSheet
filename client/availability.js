/**
 * OLAvailability – which attributes make a boon or bane available to a
 * character, and which power levels each of them gives, without any DOM.
 * script.js uses it to show one entry per bane and one chip per usable
 * attribute; server/test/availability.test.js tests it.
 *
 * An available entry is the database (or custom) boon/bane plus:
 *   usableAttributes  attributes of the character that are high enough,
 *   weaponSources     [{ name, attributes }] equipped weapons that list the
 *                     bane, with the attributes those weapons attack with.
 *
 * Weapon rule (core rules, chapter 6): a weapon that lists a bane can invoke
 * it with the weapon's attacking attribute, and the bane's power level counts
 * as one lower for the attribute prerequisite. A forceful weapon attacks with
 * Might, a precise one with Agility.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OLAvailability = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const key = (v) => String(v == null ? '' : v).trim().toLowerCase();
    const list = (v) => (Array.isArray(v) ? v : []);
    const uniq = (values) => [...new Set(values.map(key).filter(Boolean))];

    // The attributes a weapon attacks with.
    function weaponAttributes(weapon) {
        const props = list(weapon && weapon.properties).map(key);
        const out = [];
        if (props.includes('forceful')) out.push('might');
        if (props.includes('precise')) out.push('agility');
        return out;
    }

    // One entry per name. Entries with the same name (a bane the character
    // can invoke by an attribute, and again through a weapon) are folded into
    // the first one: their usable attributes and weapon sources are combined.
    // The order of first appearance is kept; the input is not changed.
    function mergeByName(entries) {
        const byName = new Map();
        for (const entry of list(entries)) {
            if (!entry || !key(entry.name)) continue;
            const name = key(entry.name);
            const usable = uniq(list(entry.usableAttributes));
            const sources = list(entry.weaponSources).slice();
            if (entry.isWeaponBased && entry.weaponSource) {
                sources.push({ name: String(entry.weaponSource), attributes: uniq(list(entry.weaponAttributes)) });
            }
            const known = byName.get(name);
            if (!known) {
                byName.set(name, Object.assign({}, entry, {
                    usableAttributes: usable,
                    weaponSources: sources,
                    // Only through a weapon, as long as no attribute entry joins
                    isWeaponBased: !!entry.isWeaponBased,
                }));
                continue;
            }
            known.usableAttributes = uniq(known.usableAttributes.concat(usable));
            known.weaponSources = known.weaponSources.concat(sources);
            if (!entry.isWeaponBased) known.isWeaponBased = false;
        }
        return [...byName.values()];
    }

    // The attributes the character can invoke an entry with, and the power
    // levels each of them gives: [{ attribute, levels, direct, weapons }].
    //  - by its own score: every power level the score reaches (`direct`);
    //  - through an equipped weapon that lists the entry and attacks with that
    //    attribute: every power level the score reaches with one level less
    //    required (`weapons` names them).
    // Attributes that give no power level are left out. They are ordered by
    // the highest power level they reach; attributes that reach the same
    // level are in alphabetical order.
    // scoreOf(attribute) is the character's score.
    function attributeOptions(entry, scoreOf) {
        const score = typeof scoreOf === 'function' ? scoreOf : () => 0;
        const levels = list(entry && entry.powerLevels).map(Number).filter(Number.isFinite).sort((x, y) => x - y);
        const own = uniq(list(entry && entry.attributes));
        const weaponsBy = new Map(); // attribute -> [weapon names]
        for (const source of list(entry && entry.weaponSources)) {
            for (const attribute of uniq(list(source && source.attributes))) {
                if (!weaponsBy.has(attribute)) weaponsBy.set(attribute, []);
                if (source.name && !weaponsBy.get(attribute).includes(source.name)) weaponsBy.get(attribute).push(source.name);
            }
        }
        const order = own.concat([...weaponsBy.keys()].filter((a) => !own.includes(a)));
        const options = [];
        order.forEach((attribute, index) => {
            const value = Number(score(attribute)) || 0;
            const byScore = own.includes(attribute) ? levels.filter((level) => value >= level) : [];
            const byWeapon = weaponsBy.has(attribute) ? levels.filter((level) => value >= level - 1) : [];
            const all = byWeapon.length > byScore.length ? byWeapon : byScore;
            if (!all.length) return;
            options.push({
                attribute,
                levels: all,
                direct: byScore.length > 0,
                // The weapon is named when it adds something to the own score
                weapons: byWeapon.length > byScore.length ? weaponsBy.get(attribute) : [],
                index,
            });
        });
        options.sort((x, y) =>
            (y.levels[y.levels.length - 1] - x.levels[x.levels.length - 1]) || x.attribute.localeCompare(y.attribute));
        return options.map(({ index, ...option }) => option);
    }

    // The option to show: the chosen attribute if it is still an option,
    // otherwise the best one. null when there is none.
    function chosenOption(options, chosen) {
        const all = list(options);
        return all.find((o) => o.attribute === key(chosen)) || all[0] || null;
    }

    // The power levels the character can invoke at all (any attribute).
    function powerLevels(entry, scoreOf) {
        const levels = new Set(attributeOptions(entry, scoreOf).flatMap((o) => o.levels));
        return [...levels].sort((x, y) => x - y);
    }

    return { weaponAttributes, mergeByName, attributeOptions, chosenOption, powerLevels };
});
