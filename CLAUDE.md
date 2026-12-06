# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A character sheet web app for the Open Legend RPG with user accounts, a MySQL-backed API and live sync. Two parts:

- `client/` – the single-page frontend: HTML/CSS/vanilla JS (ES6+), no build step. External deps from CDN in `index.html`: Font Awesome (icons) and jsPDF (PDF export).
- `server/` – Fastify 5 (plain JS, ESM) + MySQL 8 backend: session-cookie auth (scrypt), invite-only registration, email verification/password reset via Resend, Discord OAuth, characters CRUD, GM groups, admin endpoints and a WebSocket hub for live updates. It also serves `client/` statically: `index.html` is rendered once at startup with `?v=<content hash>` on every local script/stylesheet URL and sent with `Cache-Control: no-cache` (`lib/assets.js`), so new assets are picked up right after a deploy while the files themselves are cached for days. Anything else referenced from `index.html` with a relative `.css`/`.js` URL is versioned automatically.

Production runs on a Hetzner box via Docker Compose at https://ol-character.de: a shared Caddy proxy stack (`deploy/docker-compose.proxy.yml`, network `olchar-proxy`) in front of per-instance app + MySQL stacks (`docker-compose.prod.yml`). `main` deploys to production (`/opt/olchar/app`); any branch can be deployed manually (Actions -> Deploy) to the test system https://test.ol-character.de (`/opt/olchar-test/app`). See `DEPLOY.md` for the runbook; `deploy/` holds Caddyfile, bootstrap/deploy/backup scripts; `.github/workflows/` has CI (lint + tests + docker build) and the deploy workflow.

## Changelog

Every change a user can notice must be recorded in `client/changelog.js` as part of the same change (same commit/PR): no feature, improvement or bug fix is done until its changelog line is written. This applies to every task from now on.

- `window.OL_CHANGELOG` lists releases, newest first: `{ version, date, summary?, features: [], fixes: [] }`. New features and improvements go into `features`, bug fixes into `fixes`.
- Write for players, not developers: one short, understandable sentence per change, in English, without file or function names. Leave out purely internal work (refactoring, tests, CI, deploy).
- The topmost release's `version` is the app version shown in the header (`window.OL_APP_VERSION`). Add to the topmost release while it has not been deployed to production yet; otherwise start a new release above it. New features raise the minor version (1.2.0 -> 1.3.0), fix-only releases the patch version (1.2.0 -> 1.2.1). Set `date` (YYYY-MM-DD) to the day of the change.

## Working on issues

Issues on GitHub (`Tenshinzo/OL-CharacterSheet`) are the unit of work. These steps apply whenever work on an issue starts, before the first code change:

1. **Check that nobody else is on it.** Look at the issue's assignees and labels and for open pull requests or branches that reference it (`gh issue view <n> --json assignees,labels,state`, `gh pr list --search "<n> in:title,body"`, `git branch -r | grep "/<n>-"`). If it is assigned to someone other than the current git user, carries the `in progress` label from someone else, or has an open PR or branch by someone else, stop and warn the user: say who is on it and what exists, and continue only after they confirm.
2. **Claim it.** The status "In progress" is the label `in progress` (the repository has no project board). Add it and assign the issue to the GitHub account of the current git user: `gh issue edit <n> --add-label "in progress" --add-assignee @me`.
3. If work on an issue is given up, remove the label and the assignee again (`gh issue edit <n> --remove-label "in progress" --remove-assignee @me`). An issue closed by its pull request keeps both.
4. If a step cannot be done (missing permission or token scope), say so instead of skipping it silently.

Branches are named `feature/<issue>-short-description` or `fix/<issue>-short-description` and start from an up-to-date `main`.

## Running locally

```
docker compose -f docker-compose.dev.yml up -d     # MySQL on 127.0.0.1:3307
cd server && cp .env.example .env                 # edit DB_PORT=3307 etc.
npm install && npm run dev                        # http://localhost:3000, migrations run on start
node src/cli.js invite 1                          # invite code for registering a user
node src/cli.js promote <email>                   # make a user admin
node src/cli.js reset-password <email> <password>
```

Without `RESEND_API_KEY` mails are logged to stdout (verification/reset links). `npm test` (node:test: 51 API tests incl. WebSocket, plus unit tests that run without a database, `test/hp.test.js` for the hit point rules in `client/hp.js` `test/notes-board.test.js` for the notes board model in `client/notes-board.js` and `test/equipment.test.js` for `client/equipment.js`: `node --test test/hp.test.js`) needs the dev MySQL and a database `olchar_test` the `olchar` user can access; `npm run lint` runs ESLint. CI runs both.

Frontend changes are still verified by hand in a browser: the app logs heavily and shows a red overlay if `CharacterSheetApp` fails to construct. The app uses no browser dialogs (see "Dialogs and dropdowns"), so nothing blocks browser automation.

## Architecture

### Server (`server/src`)
`app.js` builds the Fastify instance (cookie, rate-limit, websocket, static, `/api` prefix, JSON error handler, same-origin check for mutating requests). `index.js` runs migrations (`migrations/*.sql`, tracked in `schema_migrations`), seeds the `ADMIN_EMAIL` account, then listens. Routes live in `routes/` (auth, characters, userdata, groups, admin, ws); shared helpers in `lib/` (crypto, session, mail, validate, permissions, hub). `config.js` reads env vars (and a `.env` file in `server/` or the repo root).

Data model (`migrations/001_initial.sql`): `users`, `sessions` (hashed tokens), `invites`, `email_tokens`, `characters` (full character JSON in `data` plus denormalised `owner_id`, `kind`, `primary_character_id`, `version`), `user_data` (per-user JSON blobs: `settings`, `customBoons`, `customBanes`), `groups`, `group_members`, `group_characters`.

Access model (`lib/permissions.js`): owners have full access; the GM of a group gets read+edit on every primary character assigned to that group plus its alternate forms/companions (recursive CTE over `primary_character_id`). Only owners may delete (cascades through the hierarchy). Character ids are client-generated (UUIDs; legacy timestamp ids are accepted) and globally unique.

Live updates: every write broadcasts `character.created|updated|deleted` (and `group.*`, `characters.refresh`) via `lib/hub.js` to the owner and interested GMs, excluding the originating `X-Client-Id`. The client reconciles and never echoes.

### Client (`client/`)
Load order in `index.html`: `gameDatabase.js`, `dialogs.js` (`OLDialogs`) and, further down, `custom-select.js` (`OLCustomSelect`; see "Dialogs and dropdowns"), `hp.js` (`OLHitPoints`: the hit point rules as pure functions, see "Rules formulas"), `notes-board.js` (`OLNotesBoard`: the campaign notes board, see "Campaign notes"), `equipment.js` (`OLEquipment`: equipment logic, see "Equipment"), `favorites.js` (`OLFavorites`, see "Favorite boons and banes"), `availability.js` (`OLAvailability`, see "Available boons and banes"), `api.js`, `auth-ui.js`, `groups-ui.js`, `admin-ui.js`, `feedback-ui.js` (bug report dialog → `POST /api/feedback` → GitHub issue), `changelog.js` (release list and app version, see "Changelog" above), `changelog-ui.js` (`OLChangelogUI`: changelog dialog, opened from the version button `#changelogButton` in the app header and from the user menu), `script.js`. `api.js` exposes `window.OLCloud` (REST helpers, WebSocket with reconnect, and `sync`, a debounced outbound queue with offline retry and status events). The three `*-ui.js` modules render their pages into `#cloudPages` and expose `OLAuthUI` / `OLGroupsUI` / `OLAdminUI` with `mount()` / `show(route, params)`; their layout lives in `cloud.css`.

Styling is four stylesheets, loaded in this order (see "Styling" below): `theme.css` (design system), `sheet.css` (character sheet layout), `pages.css` (overview, options list, dialogs), `cloud.css` (account/groups/admin pages and the user menu). Fonts come from Google Fonts (EB Garamond for text, Cinzel and IM Fell English SC for headings).

`script.js` defines the single class `CharacterSheetApp` (`window.app`). The `// === CLOUD SYNC, AUTH & ROUTING ===` block is the integration layer: `initializeCloud()` → `checkAuth()` → `onAuthenticated()` → `loadFromServer()`; hash routing via `handleRoute()` / `navigate()` / `showPage()`; `applyRemoteCharacter()` mutates characters in place (so `this.currentCharacter` stays valid) and `refreshOpenSheet()` re-renders without re-registering listeners or clobbering the focused input. `saveCharacters()` is the single write sink: it diffs each character against `this.cloud.snapshot` and queues only changed ones; deletes go through `deleteCharacter()` explicitly. `applyRemoteCharacter()` ignores server states of a character while our own change of it is still queued or in flight (`OLCloud.sync.isPending(id)`), so fast clicks never jump back; after a flush the versions our writes produced are stored (`sync` event `flushed` with `entries`). `saveCharacters()` does nothing while `refreshOpenSheet()` applies a remote change (`this.cloud.applyingRemote`), so re-rendering never echoes a change back. Cheap counters (legend points) save with `saveCharacters()` directly instead of `autoSave()`, which re-reads the whole sheet. `this.characterMeta[id]` holds `{ownerId, ownerName, access: 'owner'|'gm', version}`; GM-visible characters live in `this.characters` too and render in separate sections on the main page.

### `CharacterSheetApp` (script.js)
One monolithic class holding all state and behavior:
- `this.characters` — array of all character objects the user can see (own + GM-visible), loaded via `loadFromServer()` and synced through `saveCharacters()`.
- `this.currentCharacter` — the character currently shown on the sheet page. Most `update*`/`calculate*` methods read from it and DOM inputs, then write back.
- `this.customBoons` / `this.customBanes` — user-defined entries persisted per user on the server (`user_data`); they are merged with `GAME_DATABASE` entries wherever boons/banes are listed (`findBoonOrBane`, `getBoonOrBaneByName`).

Pages are plain `<div>`s toggled by `showMainPage()`, `showCharacterSheetPage(mode)`, `showOptionsListPage()` (`#mainPage`, `#characterSheetPage`, `#optionsListPage`) and `showPage(id)` for the cloud pages. The sheet page shows a fixed column (`.sheet-sidebar`: vitals + `#statsSection`) beside tabbed sections (`.content-section`, one per `.nav-tab[data-section]`); `switchSection(name)` toggles the `active` class and remembers `this.activeSection`. Below 1000px the attributes become a "Stats" tab (`wideSheetQuery` in script.js and the media query in `sheet.css` must use the same breakpoint). The sheet page has an edit mode and a view mode (`enableViewMode` / `disableViewMode`); some inputs exist twice (e.g. `wealthScore` vs `viewWealthScore`), so saving code must read whichever is active.

Saving: `saveCurrentCharacter()` (with notification) and `saveCurrentCharacterSilently()` / `autoSave()` copy form values into `currentCharacter` and call `saveCharacters()` (which syncs to the server). `setupAutoSave()` wires `change` listeners only on a handful of text inputs; attribute changes save through the +/- button path (`increaseAttribute` / `decreaseAttribute` → `validateAttributeChange`). When adding a new persisted field, make sure it is written in the silent save path and, if it has its own input, in `refreshOpenSheet()` too.

Rendering pattern: data mutation → `populateX()` rebuilds that section's DOM from `currentCharacter` → `updateDefenseStats()` / `updateMaxHP()` / `updateAttributeDisplays()` recompute derived numbers. `displayCharacter()` is the full re-render used when loading a character.

### Character hierarchy (alternate forms & companions)
Characters are flat entries in `this.characters`, linked by IDs rather than nesting:
- Alternate Form feat: form characters have `isAlternateForm`, `primaryCharacterId`, `maxAttributePoints`; the primary has `alternateForms: [{characterId, ...}]`.
- Companion feat: companions have `isCompanion`, `companionTier`; the parent has `companions: [{characterId, tier, name}]`.

`sync*ToRelatedCharacters()` methods (damage, legend points, XP, boons, banes, equipment, perks, flaws) propagate shared state across a hierarchy; `getAllCharactersInHierarchy()` / `getRelatedCharacters()` resolve the links. `recalculateAlternateFormMaxPoints` / `recalculateCompanionMaxPoints` derive point budgets from the primary's level. Export/import must preserve these links (`showSingleCharacterExportModalWithHierarchy`, `processImportedCharacterHierarchy`), and imported characters receive new IDs, so remapping is required.

### Campaign notes (`notes-board.js`)
The "Notes" tab (`#notesSection`, host `#notesBoard`) shows a board of note cards joined by lines. `client/notes-board.js` has two parts: a model of pure functions on `{ cards: [{id, x, y, w, h, title, text, color, icon}], links: [{id, from, to, fromSide, toSide}] }` (`normalize`, `addCard`, `updateCard`, `removeCard`, `addLink`, `removeLink`, ...; they never mutate and always return a sanitised board, tested by `server/test/notes-board.test.js`) and `mount(host, { onChange })`, the UI, which owns its DOM and returns `{ setBoard(board, key), refresh() }`.

script.js only connects it (`// === CAMPAIGN NOTES ===`): `showNotesBoard()` mounts on first use and hands over `currentCharacter.notesBoard` (called from `displayCharacter`, `refreshOpenSheet` and when the tab opens); `onNotesBoardChange()` stores the board on the character and its alternate forms and calls `saveCharacters()` debounced. `icon` is a key of the `ICONS` list in that file (kind of note: person, house, monster, weapon, ...), chosen from the menu beside the title; add new kinds there with a Font Awesome class that exists in the version loaded by `index.html`, and never rename a key. Cards are connected by dragging from one of the four connection points on a card's edge (`.note-card-port`, sides `top|right|bottom|left`) to a connection point of another card; while dragging, the point closest to the pointer on the card under it is the target. A line runs from `fromSide` of one card to `toSide` of the other and stays there when cards move; two cards have at most one line, and connecting them again moves it. A line is removed by selecting it. Undo/redo (`createHistory` in the model; toolbar buttons and Ctrl/Cmd+Z, Ctrl+Y or Shift+Ctrl/Cmd+Z while the board is on screen and focus is not in a text field) keeps earlier boards per mounted board: every change calls `remember()` before it replaces `board`, typing in one field merges into one step, and the history is cleared when another character is shown or the board changes from outside. The board is usable in view mode and edit mode. `cleanCharacterForExport` deletes `notesBoard`: notes are not exported and not in the PDF. Pan and zoom are per device (`localStorage`, key `olNotesView:<character id>`), not part of the board. Card positions and sizes are the one place where inline styles are set from JS; the look of the board is in `theme.css` (".notes-*", ".note-card*").

### Rules formulas (where they live)
- Level = `1 + floor(XP / 3)`; attribute points = `40 + 3 * XP` for primaries (`getCharacterAvailableAttributePoints`).
- Attribute cost is triangular: `score * (score + 1) / 2` (`calculateAttributeCost`). Max attribute by level in `getMaxAttributeValue`.
- Hit points live in `client/hp.js` (`window.OLHitPoints`, pure functions, tested by `server/test/hp.test.js`); script.js only reads inputs, calls it and stores the result (`commitHP`). Max HP = `10 + 2 * (Fortitude + Presence + Will)` plus 5 per tier of Tough as Nails and `customHealthBuff` (`calculateMaxHP` -> `OLHitPoints.baseMaxHP`). A character stores two counters shared by all its forms, `totalDamageTaken` (normal damage) and `lethalDamage`; `baseMaxHP`, `maxHP = baseMaxHP - lethalDamage` and `currentHP = maxHP - totalDamageTaken` are derived from them (`updateMaxHP`), so HP survives form and attribute changes. Rules implemented there: HP stays between 0 and the maximum, lethal damage is capped at the base maximum and untouched by healing/rest, attacks deal at least 3 damage, a conscious character keeps 1 HP when changing form. Change HP only through `OLHitPoints`, and add a test when a rule changes.
- Defenses in `updateDefenseStats`, with equipment/feat/boon-bane modifiers from `getEquipmentBonus`, `getFeatBonus`, `getBoonsBanesBonus`, and feat-based attribute substitution in `getEffectiveAttributeScore`.
- Many feats and banes have hard-coded special handling by name (e.g. `hasFeat('...')`, `add<Bane>Effects` / `remove<Bane>Effects` for conditions like Blinded, Fatigued, Provoked). When renaming database entries, grep script.js for the literal name.

### Persistence, migration, export
Character objects stored on the server are the full in-memory shape (see `createNewCharacter()` for the canonical default object). `applyLoadMigrations()` runs `migrateLegacyFields()` / `migrateAdvantageDisadvantageCounts()` on every character loaded from the server; add new client-side migrations there. `loadCharacters()` now only reads the old localStorage key for the one-time legacy import (`maybeOfferLegacyImport()`).

Export strips database-derived fields (`cleanCharacterForExport` keeps e.g. feat `name`/`tier`/`customDetails`), and import rehydrates them from `GAME_DATABASE` (`reconstructCharacterFromExport`). Keep these two in sync when adding fields to feats/boons/banes/equipment.

### Dialogs and dropdowns (`dialogs.js`, `custom-select.js`)
The app shows nothing in the browser's own style except on the sign-in sheet.
- **Questions**: `window.OLDialogs.confirm({ title, message, confirmLabel, danger })` resolves `true`/`false`, `OLDialogs.prompt({ title, label, value, ... })` resolves the text or `null` (in script.js: `this.confirmDialog()` / `this.promptDialog()`). Never call `confirm()`, `prompt()` or `alert()`; a function that asks becomes `async`.
- **Dropdowns**: write a plain `<select>` as before. `custom-select.js` (`OLCustomSelect`) replaces every select on the page, and every one added later, with a widget in the app's style; the select stays the source of truth (`.value`, `change`, options, `disabled`, hiding it). Lay the widget out with `.cs` (it mirrors the select's classes as `cs--<class>`); opt a select out with `data-native`.
- **Width**: every page is as wide as the character sheet (`.app-container` sets the limit). Only `.auth-page` (sign in, register, password reset) is narrower; do not give a page its own `max-width`.

### Available boons and banes (`availability.js`)
`getAvailableBoons()` / `getAvailableBanes()` return the database or custom entries the character can invoke, each with `usableAttributes` (every attribute whose score reaches a power level). Banes listed on an equipped weapon come from `getWeaponBasedBanes()` with `weaponSource` and `weaponAttributes` (forceful -> might, precise -> agility). `client/availability.js` (`OLAvailability`, tested by `server/test/availability.test.js`) folds entries with the same name into one (`mergeByName`: combined `usableAttributes`, `weaponSources: [{name, attributes}]`), so the lists, the feat dropdowns and `getBoonOrBaneByName` see each bane once. `attributeOptions(entry, scoreOf)` returns, best first, the attributes the character can invoke an entry with and the power levels each gives (own score, or the weapon rule: attacking attribute, one power level less required). The entry shows them as chips (`attributeChipsHtml`, `wireAttributeChips` in script.js, block `// === ATTRIBUTES OF AVAILABLE BOONS & BANES ===`); the chosen chip decides the power level badges, and the choice is remembered per entry for the session (`this.attributeChoices`). Entries with fixed power levels (Boon Access, boons from equipment) keep the plain attribute text. `getAvailablePowerLevels` returns the levels of any attribute, weapon rule included.

### Favorite boons and banes (`favorites.js`)
A character stores `favoriteBoons` and `favoriteBanes`, lists of names. `client/favorites.js` (`OLFavorites`, tested by `server/test/favorites.test.js`) has the logic (`toggle`, `isFavorite`, `favoritesFirst`). In script.js (`// === FAVORITE BOONS & BANES ===`) `addFavoriteToggle()` puts the heart into the header of an entry built by `createBoonElement` / `createBaneElement`, and `toggleFavoriteBoonBane()` stores the change on the character and its alternate forms, rebuilds that list and saves. `populateAvailableBoons()` / `populateAvailableBanes()` sort alphabetically and then put the favorites first; boons and banes stay in their own lists.

### Equipment (`equipment.js`, the inventory list, the GM overview)
`client/equipment.js` (`window.OLEquipment`, tested by `server/test/equipment.test.js`) holds everything about equipment entries that needs no DOM: the icon and colour lists (`ICONS`, `COLORS`; never rename a key), `isEquipable` / `isExpendable` / `quickActions`, `adjustQuantity`, `migrateItem`, `summary` (plain-text facts), `matches` (search), `reorder` (drag and drop) and `partyEquipment` (the GM overview).

An entry of `character.equipment` has, besides the fields `addEquipment()` writes: `equipable` (items only; weapons and armor always are), `icon` (key of `ICONS`, `''` = default of the type) and `color`. "Expendable" is the universal property `expendable`; the former property `consumable` is migrated to it on load (`applyLoadMigrations`). The stored order of the array is the order shown; `character.equipmentOrderManual` marks characters whose former alphabetical display was turned into that order once.

The inventory list (`populateEquipment`, block `// === EQUIPMENT LIST ===` in script.js): each row has a grip (`startEquipmentDrag`), an icon, quick buttons by `quickActions()` (+/- via `changeEquipmentQuantity`, Equip/Unequip), Edit and Delete. `removeEquipment` asks through `confirmDialog()` (see "Dialogs and dropdowns"). `applyEquipmentFilter` hides rows for the search field (sorting is off while filtering). Icon, colour, "Equipable" and "Expendable" sit in a `.equipment-quick-settings` block above the description, in the add form (`index.html`) and in every edit form (`equipmentQuickSettingsHtml`); `readEquipmentQuickSettings` reads either.

The group page (`groups-ui.js`, `renderDetail`) shows one section at a time behind a tab bar (`detailTabs`: Members, Characters, and for the GM Equipment and Settings; it reuses the sheet's `.nav-tabs` / `.nav-tab`, which script.js therefore only touches inside `#characterSheetPage`). The GM's party overview is its "Equipment" tab (`renderEquipmentSection`): it renders `OLEquipment.partyEquipment(app.characters, group.characters)` and redraws on `character.*` WebSocket events. It needs no server endpoint because the GM's client already holds the characters.

### Equipment properties
An equipment entry has `properties` (weapon-only: `forceful`, `precise`, `defensive`, ...) and `universalProperties` (any type: `area`, `cursed`, `powerful`, ...), each with its own hand-written inputs in the add form (`index.html`, `addEquipment`, `addUniversalProperties`), in the per-item edit form (template in `populateEquipment`, `saveEquipmentChanges`) and in the formatters (`formatWeaponProperty`, `formatUniversalProperty`). Properties that need no mechanics (Augmenting, Potent, Special, Attribute bonus/penalty, Intelligent, Unfailing, Slaying) are instead one line each in `extraEquipmentProperties()` (`// === EXTRA EQUIPMENT PROPERTIES ===`): that list drives the add form (`renderExtraPropertyInputs`), the edit form (`extraPropertyEditHtml`), display and stacking. Add a new rule property there, with its description in `GAME_DATABASE.weaponProperties`, unless it changes numbers on the sheet. Free text from these fields is escaped on output.

### GM attacks wait for the player (issue #24)
When the GM (access `gm`) enters damage (`applyDamage`) or a hitting attack roll (`testAttack`) on a player's sheet, nothing is applied: `sendAttackToPlayer` stores `{ id, damage, defenseType|null, defenseValue|null, attackRoll|null, by, at }` in `character.pendingAttacks` (block `// === GM ATTACKS (CONFIRM DAMAGE) ===`). The player's client opens a dialog (`checkPendingAttacks` from `displayCharacter` and after remote updates; one at a time, "Later" postpones for the session) to take the damage or enter a defend roll; `OLHitPoints.defendedDamage` recalculates it (with the attack roll known the attack is re-checked against the higher defense, otherwise damage - (roll - defense)). The Combat tab lists open attacks (`#pendingAttacks`): the GM can apply or withdraw them, the player can respond. Damage is shared by a form family, so attacks are looked up across it. `pendingAttacks` is not exported. Lethal damage from the GM is still applied directly.

### Favorite actions and the switched-off Advantages & Disadvantages section
A favorite action (`currentCharacter.favoriteActions`, block `// === FAVORITE ACTIONS ===`) is `{ id, name, attribute, invocationTime, notes, advantage }`; `advantage` is set by hand with +/- in edit mode (above 0 advantage, below 0 disadvantage, at most 9 either way), the Edit button (edit mode only) opens an inline form on the card, and the list is sorted by dragging the grip in edit mode (`startFavoriteActionDrag`, sharing `startRowDrag` with the equipment list). The add form is edit mode only.

The Advantages & Disadvantages section of the Effects tab was switched off in 1.12.0 (issue #47): too confusing, and favorite actions no longer calculate advantage from it. Nothing was deleted, so it can come back: the markup is in `index.html` inside `<div id="advantagesSection" hidden>`, characters still store `advantages` / `disadvantages`, and the code still runs (`addAdvantage`, `addDisadvantage`, bane effects that add disadvantages, `calculateAttributeAdvantageDisadvantage`). To restore it, remove `hidden` and show the calculated value in `populateFavoriteActions` again. The initiative advantage from Lightning Reflexes and swift/slow weapons (`updateWeaponAdvantageDisplay`) is separate and still shown.

### `gameDatabase.js`
`GAME_DATABASE` has arrays `boons`, `banes`, `feats`, `perks`, `flaws`, `baseactions`, and an object `weaponProperties`. Entries are matched by `name` throughout script.js, and feats additionally by `tier`. Boons/banes carry `powerLevels`, `attributes`, `powerLevelDescriptions`; feats carry `cost`, `tiers`, `prerequisites`, `effects` keyed by tier, and optional `customInput*` fields that drive extra UI (see Alternate Form / Companion). Follow an existing entry as a template when adding content.

### Styling (`theme.css`, `sheet.css`, `pages.css`, `cloud.css`)
`theme.css` is the only place that defines how things look ("vellum & ink": oak table, vellum sheets, ink, brass, wax red): tokens on `:root` (palette, per-category `--boon-color`/`--bane-color`/`--feat-color`/`--perk-color`/`--flaw-color`, spacing `--s1`..`--s6`, `--control-h`), element-level styles for every `input`/`select`/`textarea`/`label`/checkbox and `h1`-`h6`, and the reusable parts: `.btn` (+ `-primary/-danger/-success/-warning/-info`, `-small/-large/-block`), icon buttons (`.icon-btn`, `.remove-item`, `.close`, `.attr-btn`), `.page-sheet` (one per page), `.panel` / `.panel-grid`, `.page-header`, `.section-header` (h3), `.subheading` (h4), `.form-group` / `.form-row` / `.form-inline` / `.add-item`, entries (list rows with a coloured edge: `.entry` and the aliases `.boon-item`, `.feat-item`, `.equipment-item`, ...), tags (`.tag`, `.detail-tag`, ...), `.stat`, `.alert`, `.empty-state` / `.empty-note`, `.modal`, `.notification`.

The other three stylesheets only lay those parts out. Rules to keep it consistent:
- Never restyle an input, button, heading or box outside `theme.css`; if a part is missing, add it there. Form controls are styled by element selector (wrapped in `:where()`), so a new field needs no class: wrap it in `.form-group` with a `<label>`.
- New list rows use the `.entry*` classes (or add the new name to the alias lists in section 7 of `theme.css`); set `--accent` for the edge colour.
- Do not nest a `.panel` inside a `.panel`, and do not put inline `style` (other than `display` toggles) or colours into templates in script.js; toggle a class instead (`is-invalid`, `is-required`, `expanded`, `active`).
- script.js still shows/hides many elements with inline `style.display = 'block'`, so wrappers it toggles must work as block elements.
- `.editable-only` is hidden in view mode, `.view-mode-only` in edit mode (`sheet.css`, section 3).
- Target devices are laptop and tablet; phones only need to stay usable.

## Conventions observed in the code
- Methods wrap risky DOM work in try/catch and surface failures with `showNotification(msg, type)` / `showErrorNotification`.
- `checkRequiredElements()` lists element IDs the app expects at startup; add new required IDs there if the app should fail loudly when they are missing.
- Section markers like `// === FAVORITE ACTIONS ===` delimit feature groups inside the class; add new feature methods in a similarly marked block.
