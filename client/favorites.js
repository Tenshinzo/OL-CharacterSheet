/**
 * OLFavorites – favourite boons and banes of a character, without any DOM.
 * script.js draws the hearts with it and keeps the favourites at the top of
 * the two lists of the Available Boons & Banes tab (boons and banes stay
 * separate); server/test/favorites.test.js tests it.
 *
 * A character stores two lists of names: `favoriteBoons` and `favoriteBanes`.
 * Names, because that is how boons and banes are identified everywhere
 * (GAME_DATABASE and custom entries alike). A favourite that the character
 * cannot invoke right now (another form, lower attributes) stays stored and
 * shows up at the top again once it is available.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OLFavorites = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX = 100;

    // A clean list of names: strings only, trimmed, no duplicates.
    function normalize(list) {
        const out = [];
        for (const name of Array.isArray(list) ? list : []) {
            if (typeof name !== 'string') continue;
            const clean = name.trim().slice(0, 200);
            if (clean && !out.includes(clean) && out.length < MAX) out.push(clean);
        }
        return out;
    }

    function isFavorite(list, name) {
        return normalize(list).includes(String(name || '').trim());
    }

    // The list with `name` added, or removed if it was in it. A new array.
    function toggle(list, name) {
        const clean = String(name || '').trim();
        const current = normalize(list);
        if (!clean) return current;
        if (current.includes(clean)) return current.filter((n) => n !== clean);
        return current.length >= MAX ? current : current.concat(clean);
    }

    // The entries with the favourites moved to the front. The order within
    // the favourites and within the rest stays as given. A new array.
    function favoritesFirst(entries, list) {
        const names = normalize(list);
        const all = Array.isArray(entries) ? entries.filter(Boolean) : [];
        const fav = (entry) => names.includes(String(entry.name || '').trim());
        return all.filter(fav).concat(all.filter((entry) => !fav(entry)));
    }

    // How many of the entries are favourites.
    function countIn(entries, list) {
        const names = normalize(list);
        return (Array.isArray(entries) ? entries : []).filter((e) => e && names.includes(String(e.name || '').trim())).length;
    }

    return { MAX, normalize, isFavorite, toggle, favoritesFirst, countIn };
});
