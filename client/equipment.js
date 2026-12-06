/**
 * OLEquipment – everything about equipment entries that needs no DOM: icons
 * and colours, which quick actions an entry offers, migration of older
 * entries, filtering, sorting, quantities and the party overview for the GM.
 * script.js (the sheet's equipment list) and groups-ui.js (the GM overview)
 * use it; server/test/equipment.test.js tests it under Node.
 *
 * An equipment entry (one element of character.equipment) is the object
 * script.js builds in addEquipment(). The fields this module cares about:
 *   id, name, type ('weapon' | 'armor' | 'item'), quantity, equipped,
 *   effects (the description), wealthLevel,
 *   properties (weapon properties), universalProperties (any type),
 *   equipable   an item can be equipped (weapons and armor always can),
 *   icon        key of ICONS, '' = the default icon of its type,
 *   color       key of COLORS.
 * "Expendable" is the universal property 'expendable'; it gives the entry
 * +/- buttons for its quantity. The former property 'consumable' was merged
 * into it.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OLEquipment = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_QUANTITY = 9999;

    // What an entry is, for telling entries apart at a glance. `key` is stored
    // on the entry (never rename one); `icon` is its Font Awesome class.
    const ICONS = [
        { key: 'item', icon: 'fa-box', label: 'Item' },
        { key: 'weapon', icon: 'fa-khanda', label: 'Melee weapon' },
        { key: 'fist', icon: 'fa-fist-raised', label: 'Unarmed or natural weapon' },
        { key: 'ranged', icon: 'fa-crosshairs', label: 'Ranged weapon' },
        { key: 'gun', icon: 'fa-gun', label: 'Firearm' },
        { key: 'ammo', icon: 'fa-bullseye', label: 'Ammunition' },
        { key: 'bomb', icon: 'fa-bomb', label: 'Explosive' },
        { key: 'shield', icon: 'fa-shield-alt', label: 'Shield' },
        { key: 'armor', icon: 'fa-vest', label: 'Armor' },
        { key: 'helmet', icon: 'fa-hard-hat', label: 'Helmet' },
        { key: 'clothing', icon: 'fa-tshirt', label: 'Clothing' },
        { key: 'boots', icon: 'fa-shoe-prints', label: 'Boots' },
        { key: 'mask', icon: 'fa-mask', label: 'Mask or disguise' },
        { key: 'ring', icon: 'fa-ring', label: 'Ring' },
        { key: 'gem', icon: 'fa-gem', label: 'Jewel or amulet' },
        { key: 'potion', icon: 'fa-flask', label: 'Potion' },
        { key: 'poison', icon: 'fa-skull-crossbones', label: 'Poison' },
        { key: 'medicine', icon: 'fa-briefcase-medical', label: 'Medicine' },
        { key: 'herb', icon: 'fa-leaf', label: 'Herb or ingredient' },
        { key: 'food', icon: 'fa-drumstick-bite', label: 'Food' },
        { key: 'drink', icon: 'fa-wine-bottle', label: 'Drink' },
        { key: 'scroll', icon: 'fa-scroll', label: 'Scroll or letter' },
        { key: 'book', icon: 'fa-book', label: 'Book' },
        { key: 'map', icon: 'fa-map', label: 'Map' },
        { key: 'compass', icon: 'fa-compass', label: 'Compass or instrument' },
        { key: 'key', icon: 'fa-key', label: 'Key' },
        { key: 'coins', icon: 'fa-coins', label: 'Money or valuables' },
        { key: 'tool', icon: 'fa-tools', label: 'Tools' },
        { key: 'hammer', icon: 'fa-hammer', label: 'Hammer or crafting gear' },
        { key: 'light', icon: 'fa-fire', label: 'Torch or light' },
        { key: 'bag', icon: 'fa-shopping-bag', label: 'Bag or container' },
        { key: 'magic', icon: 'fa-magic', label: 'Wand or magic item' },
        { key: 'arcane', icon: 'fa-hat-wizard', label: 'Arcane focus' },
        { key: 'tech', icon: 'fa-microchip', label: 'Technology' },
        { key: 'energy', icon: 'fa-bolt', label: 'Energy or power source' },
        { key: 'music', icon: 'fa-guitar', label: 'Musical instrument' },
        { key: 'feather', icon: 'fa-feather', label: 'Quill or trinket' },
        { key: 'dice', icon: 'fa-dice-d20', label: 'Game or curiosity' },
        { key: 'mount', icon: 'fa-horse', label: 'Mount' },
    ];
    const ICON_KEYS = new Set(ICONS.map((i) => i.key));
    const DEFAULT_ICON = { weapon: 'weapon', armor: 'armor', item: 'item' };

    // Entry colours; theme.css maps each to an accent (.equipment-item--<name>).
    const COLORS = ['plain', 'green', 'red', 'gold', 'purple', 'brown', 'blue'];

    const props = (item) => (item && Array.isArray(item.universalProperties) ? item.universalProperties : []);
    const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

    // The icon an entry is drawn with: its own, or the default of its type.
    function iconOf(item) {
        const key = item && ICON_KEYS.has(item.icon) ? item.icon : DEFAULT_ICON[item && item.type] || 'item';
        return ICONS.find((i) => i.key === key);
    }

    function colorOf(item) {
        return item && COLORS.includes(item.color) ? item.color : 'plain';
    }

    // Weapons and armor can always be equipped; items only when marked so.
    function isEquipable(item) {
        if (!item) return false;
        return item.type === 'weapon' || item.type === 'armor' || item.equipable === true;
    }

    function isExpendable(item) {
        return props(item).includes('expendable');
    }

    // Which quick buttons an entry shows in the list.
    function quickActions(item) {
        return { equip: isEquipable(item) || !!(item && item.equipped), quantity: isExpendable(item) };
    }

    function quantityOf(item) {
        const n = Number(item && item.quantity);
        if (!Number.isFinite(n)) return 1;
        return Math.max(0, Math.min(MAX_QUANTITY, Math.floor(n)));
    }

    // New quantity after a click on + or -: never below zero.
    function adjustQuantity(item, delta) {
        const d = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 0;
        return Math.max(0, Math.min(MAX_QUANTITY, quantityOf(item) + d));
    }

    // Brings an entry stored by an older version up to date, in place.
    // Returns true when it changed something.
    //  - 'consumable' became 'expendable';
    //  - items stored before "equipable" existed could all be equipped: one
    //    that is equipped stays equipable, the others start out not equipable.
    function migrateItem(item) {
        if (!item || typeof item !== 'object') return false;
        let changed = false;
        if (Array.isArray(item.universalProperties) && item.universalProperties.includes('consumable')) {
            const next = item.universalProperties.filter((p) => p !== 'consumable');
            if (!next.includes('expendable')) next.push('expendable');
            item.universalProperties = next;
            changed = true;
        }
        if (item.type === 'item' && typeof item.equipable !== 'boolean') {
            item.equipable = item.equipped === true;
            changed = true;
        }
        return changed;
    }

    function migrateEquipment(list) {
        let changed = false;
        for (const item of Array.isArray(list) ? list : []) {
            if (migrateItem(item)) changed = true;
        }
        return changed;
    }

    const cap = (s) => text(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

    // Short plain-text facts about an entry, for the GM overview and for
    // searching: "WL 2", "Two-handed melee", "Forceful", "Area (10' cube)", ...
    function summary(item) {
        if (!item) return [];
        const out = [];
        if (Number(item.wealthLevel) > 0) out.push('WL ' + Number(item.wealthLevel));
        if (item.type === 'armor' && Number(item.armorDefense) > 0) out.push('Armor +' + Number(item.armorDefense));
        if (item.weaponCategory) out.push(cap(text(item.weaponCategory).replace(/-/g, ' ')));
        if (item.rangeIncrement) out.push(cap(item.rangeIncrement) + ' ranged');
        for (const p of Array.isArray(item.properties) ? item.properties : []) {
            if (p === 'defensive') out.push('Defensive ' + (item.defensiveValue || 1));
            else if (p === 'deadly') out.push('Deadly ' + (item.deadlyValue || 1));
            else if (p === 'damageType') out.push('Damage: ' + (item.damageType || '?'));
            else if (p === 'baneful') out.push('Baneful' + (item.banefulBane ? ' (' + item.banefulBane + ')' : ''));
            else out.push(cap(p));
        }
        for (const p of props(item)) {
            if (p === 'area') out.push('Area' + (item.areaSize ? ' (' + item.areaSize + ')' : ''));
            else if (p === 'powerful') out.push('Powerful ' + (item.powerfulValue || 1));
            else if (p === 'cursed') out.push('Cursed' + (item.cursedBane ? ' (' + item.cursedBane + ')' : ''));
            else if (p === 'persistent') out.push('Persistent' + (item.persistentBoon ? ' (' + item.persistentBoon + ')' : ''));
            else if (p === 'reliable') out.push('Reliable' + (item.reliableBoon ? ' (' + item.reliableBoon + ')' : ''));
            else if (p === 'slaying') out.push('Slaying' + (item.slayingType ? ' (' + item.slayingType + ')' : ''));
            else if (p === 'special') out.push('Special' + (item.specialProperty ? ' (' + item.specialProperty + ')' : ''));
            else if (p === 'attributeModifier') out.push(item.attributeModifier ? text(item.attributeModifier) : 'Attribute bonus/penalty');
            else out.push(cap(p));
        }
        for (const b of Array.isArray(item.banes) ? item.banes : []) out.push(text(b));
        return out;
    }

    // Does an entry match a search text? Every word must occur somewhere in
    // its name, type, description or facts. An empty search matches all.
    function matches(item, query) {
        const words = text(query).toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) return true;
        if (!item) return false;
        const hay = [item.name, item.type, item.effects, item.equipped ? 'equipped' : '', iconOf(item).label]
            .concat(summary(item)).map(text).join(' \n ').toLowerCase();
        return words.every((w) => hay.includes(w));
    }

    // New order after dragging the entry `movedId` onto the entry `targetId`,
    // before or after it. Unknown ids, or dropping an entry on itself, change
    // nothing. Returns a new array.
    function reorder(list, movedId, targetId, after) {
        const items = Array.isArray(list) ? list.slice() : [];
        const from = items.findIndex((e) => e && e.id === movedId);
        if (from < 0 || movedId === targetId) return items;
        if (!items.some((e) => e && e.id === targetId)) return items;
        const [moved] = items.splice(from, 1);
        const to = items.findIndex((e) => e && e.id === targetId) + (after ? 1 : 0);
        items.splice(to, 0, moved);
        return items;
    }

    // The party's equipment for the GM. `characters` are full character
    // objects, `members` says who they belong to: [{ id, ownerName }] for the
    // primary characters of the group. Companions of those characters are
    // listed after them; alternate forms share their primary's equipment and
    // are left out. Equipped entries come first, then the stored order.
    function partyEquipment(characters, members) {
        const all = Array.isArray(characters) ? characters : [];
        const byId = new Map(all.map((c) => [c && c.id, c]));
        const rows = [];
        const add = (character, ownerName, companionOf) => {
            const items = (Array.isArray(character.equipment) ? character.equipment : []).filter(Boolean);
            const sorted = items.filter((e) => e.equipped).concat(items.filter((e) => !e.equipped));
            rows.push({
                characterId: character.id,
                name: text(character.name) || 'Unnamed character',
                ownerName: text(ownerName),
                companionOf: companionOf || '',
                wealthScore: Number(character.wealthScore) || 0,
                equippedCount: items.filter((e) => e.equipped).length,
                items: sorted,
            });
        };
        for (const m of Array.isArray(members) ? members : []) {
            const primary = m && byId.get(m.id);
            if (!primary) continue;
            add(primary, m.ownerName);
            for (const link of Array.isArray(primary.companions) ? primary.companions : []) {
                const companion = link && byId.get(link.characterId);
                if (companion) add(companion, m.ownerName, text(primary.name));
            }
        }
        return rows;
    }

    return {
        MAX_QUANTITY, ICONS, COLORS,
        iconOf, colorOf,
        isEquipable, isExpendable, quickActions,
        quantityOf, adjustQuantity,
        migrateItem, migrateEquipment,
        summary, matches, reorder,
        partyEquipment,
    };
});
