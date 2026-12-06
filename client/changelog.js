/**
 * Changelog and app version.
 *
 * The newest release comes first; its `version` is the app version shown in
 * the header (window.OL_APP_VERSION). changelog-ui.js renders this list.
 *
 * Every change that users can notice gets a line here in the same commit:
 *   - `features`: new features and improvements
 *   - `fixes`:    bug fixes
 * Write for players, not developers: one short sentence per line, no file or
 * function names. Purely internal work (refactoring, CI, deploy) is left out.
 *
 * Versions follow semver loosely: a release with new features raises the
 * minor version (1.2.0 -> 1.3.0), one with only fixes the patch version
 * (1.2.0 -> 1.2.1). Add to the topmost release while it has not been deployed
 * to production; otherwise start a new one above it. `date` is YYYY-MM-DD.
 */
window.OL_CHANGELOG = [
    {
        version: '1.14.1',
        date: '2026-12-06',
        fixes: [
            'GM and player no longer send each other the same change back and forth, and the "updated this sheet" message is gone; the GM is told when the player answers an attack.',
            'The legend points row keeps its width, so nothing shifts when the number changes.',
            'The + and − buttons show their sign exactly in the middle.',
        ],
        features: [],
    },
    {
        version: '1.14.0',
        date: '2026-12-06',
        features: [
            'When your GM enters damage or an attack on your sheet, you decide: take the damage, or enter your defend roll and the damage is recalculated.',
            'GMs see the attacks still waiting for the player in the Combat tab and can apply them right away or withdraw them.',
            'The base action "Your Turn" lists the minor actions you can take.',
        ],
        fixes: [
            'Clicking legend points + or - quickly no longer lags or jumps back to an earlier value.',
        ],
    },
    {
        version: '1.13.0',
        date: '2026-12-06',
        features: [
            'Base Actions explain more rules from the core book: your turn, initiative and surprise, challenge ratings, contested and group rolls, zero hit points and recovery, finishing blows, and climbing or swimming.',
            'Base Actions add details on stacking advantage and disadvantage, ranged attacks in melee, opportunity attacks and sustaining boons.',
        ],
        fixes: [],
    },
    {
        version: '1.12.0',
        date: '2026-12-06',
        features: [
            'Favorite actions have notes, for example where an advantage comes from (Martial Focus, flanking, a deadly weapon).',
            'Set the advantage or disadvantage of a favorite action yourself with the +/- buttons, when adding it or right on the action in edit mode.',
            'Favorite actions can be edited in edit mode: name, attribute, invocation time and notes.',
            'Sort favorite actions by drag and drop in edit mode; the form for adding one only shows in edit mode.',
            'The Advantages & Disadvantages section in the Effects tab is gone; favorite actions no longer calculate advantage from it.',
            'The Validate Data button is gone; boons and banes are still checked automatically.',
        ],
        fixes: [],
    },
    {
        version: '1.11.0',
        date: '2026-12-06',
        features: [
            'The side column of the sheet now shows your legend points under the health bar, as ten diamonds you can click, with − and + beside them.',
            'Guard, Toughness and Resolve moved into the Combat tab: each defense shows its score as a shield next to its breakdown and attack test.',
        ],
    },
    {
        version: '1.10.0',
        date: '2026-12-06',
        features: [
            'Favorite boons and banes: click the heart on an available boon or bane, and it stays at the top of its list in the Boons & Banes tab.',
            'Favorites are shared by all alternate forms of a character. A favorite that the current form cannot use comes back to the top once it is available again.',
            'Available boons and banes show only the attributes you can invoke them with, as chips. Click a chip to see the power levels that attribute gives; the best one is chosen at first. A chip that counts because of an equipped weapon carries a small weapon symbol.',
        ],
        fixes: [
            'A bane you can invoke by an attribute and also through an equipped weapon is listed once, not twice.',
            'Weapon banes show the power levels the weapon gives access to (its attacking attribute counts, with one power level less required).',
        ],
    },
    {
        version: '1.9.0',
        date: '2026-12-06',
        features: [
            'Choosing a feat to add now selects its lowest tier straight away, so you can add it without picking the tier first.',
            'The list of options has a search field at the top that looks through names, descriptions and requirements.',
            'The list of options can be filtered by attribute: boons and banes that use it and feats that require it. An optional power level narrows it to what that attribute score gives access to.',
            'Companions are now listed beside the character name too, with a paw before each companion and a person icon before the trainer: click a name to switch. The whole family is always shown, including the alternate forms of companions, for example "Ash / Ash Form 🐾 Pikachu 🐾 Ditto / Ditto Mewtwo".',
        ],
        fixes: [
            'Tier 3 companions can borrow feat points from their trainer again, also when the companion was first taken at a lower tier: the points are now worked out from the feats of both, so they stay correct after tier changes and removed feats.',
            "Renaming a companion or an alternate form now also updates its name on the trainer's or main character's feat.",
            'Lowering the Companion feat below Tier III is blocked while the companion still uses feat points borrowed from you.',
            'With several companions, changing the tier of one Companion feat now only changes that companion.',
            "A companion's alternate forms now share its damage, boons and other state like any other alternate form, and follow the trainer's experience.",
        ],
    },
    {
        version: '1.8.0',
        date: '2026-12-06',
        summary: 'A better inventory, and the party\'s equipment for the GM.',
        features: [
            'All dropdowns and all confirmation and input dialogs now come in the look of the app instead of the browser\'s own; long dropdown lists can be filtered by typing.',
            'Every page is as wide as the character sheet (only sign-in stays compact).',
            'GMs see the equipment of every character in their group on the group page, with a search and an "equipped only" switch. Each character\'s block can be folded away, and it follows changes live.',
            'The group page is as wide as the character sheet and has tabs: Members, Characters and, for the GM, Equipment and Settings.',
            'Sort your inventory by dragging an entry at its grip.',
            'Search field above the inventory to filter it.',
            'Give an entry an icon and a colour to find it faster in the list.',
            'New switches "Equipable" and "Expendable" above the description decide which quick buttons an entry gets: Equip / Unequip, and + / − for the quantity. Weapons and armor are always equipable.',
            'Equipped entries are marked with an "Equipped" tag.',
            'Deleting an entry asks for confirmation in a dialog of the app.',
            'All equipment properties from the rules can be chosen for weapons, armor and items: Augmenting, Potent and Special are new, and so are the legendary properties Attribute bonus/penalty, Intelligent, Unfailing and Slaying.',
            'Special, Attribute bonus/penalty and Slaying take a short note (what it does, which attribute, which creature type) that is shown on the item.',
        ],
        fixes: [
            'The property "Consumable" is gone; entries that had it are now "Expendable".',
            'Items that are not equipable no longer show an Equip button. Existing items that were not equipped start out as not equipable; tick "Equipable" when editing them to get the button back.',
            'Names and descriptions with special characters are shown as typed in the inventory.',
            'Two items that differ only in such a note are no longer stacked into one.',
        ],
    },
    {
        version: '1.7.0',
        date: '2026-12-06',
        features: [
            'In edit mode every feat on the sheet lists all its tiers: the tiers you have are shown normally, higher tiers in grey with their cost and what you still need for them.',
            'The feat and tier lists for adding a feat are new dropdowns in the style of the sheet: they show all feats in two groups, "Available" and "Skill Issue" (requirements not met yet, in red italics), and long lists can be filtered by typing.',
            'Choosing a feat or tier whose requirements you do not meet shows a red note that says what is missing.',
        ],
    },
    {
        version: '1.6.1',
        date: '2026-12-06',
        fixes: [
            'The Demoralized bane is now available to characters who can invoke it with Persuasion.',
            "A GM looking at a player's sheet now also sees that player's own custom boons and banes.",
        ],
    },
    {
        version: '1.6.0',
        date: '2026-12-06',
        features: [
            'Alternate forms are now listed beside the character name at the top of the sheet, for example "Benni / Benjamin": click a name to switch to that form.',
        ],
        fixes: [
            'Taking the Alternate Form or Companion feat shows the name field again, so the new form or companion can be created.',
        ],
    },
    {
        version: '1.5.1',
        date: '2026-12-06',
        fixes: [
            'Changing the tier of a feat now updates and saves the used and remaining feat points, also for imported characters and older feats.',
            'Alternate forms and companions check tier changes against their own feat point budget.',
        ],
    },
    {
        version: '1.5.0',
        date: '2026-12-06',
        summary: 'A notes board for your campaign.',
        features: [
            'New "Notes" tab on the character sheet: a free board for campaign notes. Add note cards with a title, text and colour, and move and resize them.',
            'Give each note an icon that says what it is about: a person, a house, a monster, a weapon, a clue and many more.',
            'Connect notes with lines: drag from one of the dots on the edge of a note to a dot on another note. The line stays attached to those two dots.',
            'Undo and redo on the board (Ctrl+Z / Ctrl+Y, or the buttons): a note deleted by mistake comes back with its text and its lines.',
            'The board can be moved and zoomed, and works in view mode and in edit mode.',
            'Notes are saved with the character, synced live across your devices and shared by all alternate forms. Your GM can see them like the rest of the sheet. They are not part of the export or the PDF.',
        ],
        fixes: [],
    },
    {
        version: '1.4.0',
        date: '2026-12-06',
        features: [
            'The list of all boons, banes, feats, perks and flaws now opens in its own tab, so you can keep it open next to your character.',
            'The character sheet has a "List of Options" button that opens this list.',
        ],
        fixes: [],
    },
    {
        version: '1.3.0',
        date: '2026-12-06',
        summary: 'Damage and healing follow the Open Legend rules.',
        features: [
            'The health bar shows current and maximum hit points and marks an unconscious character.',
            '"Reset HP" is now "Rest (full HP)": ten minutes of rest return hit points to their maximum, lethal damage stays.',
            'The lethal damage box shows how much lethal damage heals per day of rest.',
            'Damage to a character at 0 hit points reminds you of the finishing blow roll.',
            'Password fields on the sign-in, registration and password reset pages have an eye button that shows or hides what you typed.',
        ],
        fixes: [
            'Hit points stop at 0 and at the maximum. Healing after a heavy hit starts from 0 instead of first working off the excess damage.',
            'Lethal damage lowers current and maximum hit points correctly, cannot exceed the maximum hit points, and is not healed by normal healing or resting.',
            'Negative amounts in the damage and healing fields are rejected instead of healing or hurting the character.',
            'Damage from the attack test on a defense is recorded like any other damage and carries over to alternate forms.',
            'Changing form keeps the damage taken, and a conscious character keeps at least 1 hit point.',
            'The PDF export shows 0 hit points for an unconscious character instead of the maximum.',
        ],
    },
    {
        version: '1.2.0',
        date: '2026-12-06',
        summary: 'A tidier character sheet and this changelog.',
        features: [
            'Changelog: the version button in the top bar (and the entry in the user menu) shows what changed in each version.',
            'The character sheet uses one layout for editing and viewing: hit points, defenses and attributes stay in a fixed column beside the tabbed sections. On narrow screens the attributes move into a "Stats" tab.',
            '"Initiative & Movement" moved into the Combat tab.',
            'The sheet remembers the open tab when you switch between edit and view mode.',
            'Equipment tags are always visible, and the edit form opens per item.',
            'Several notifications stack instead of covering each other.',
            'More readable text: body text, labels and inputs share one typeface, and buttons, fields and boxes look the same on every page.',
        ],
        fixes: [
            'A character with both Haste and Slowed could not be opened.',
        ],
    },
    {
        version: '1.1.1',
        date: '2026-12-06',
        fixes: [
            'The boon and bane lists no longer break when a custom boon or bane has incomplete data.',
        ],
    },
    {
        version: '1.1.0',
        date: '2026-11-27',
        summary: 'A new look.',
        features: [
            'New "vellum & ink" design for the whole app.',
            'Edit mode uses the full page width on wide screens.',
            'Updates arrive right away: after a new version is released, a reload is enough, without clearing the browser cache.',
        ],
        fixes: [
            'View mode no longer overflows on wide screens.',
            'Scrolling on the iPad is smoother.',
            'View mode polish: sizes, spacing, hover effects and field styles.',
        ],
    },
    {
        version: '1.0.0',
        date: '2026-10-10',
        summary: 'Open Legend Online Character Sheet moves to the cloud.',
        features: [
            'Accounts and a database: your characters are stored on the server instead of in the browser, so they are available on every device and stay in sync live.',
            'Sign in with email and password or with Discord (single sign-on), including email verification and password reset.',
            'Registration is invite-only: you need an invite code to create an account.',
            'Groups: a game master can see and edit the characters of their group.',
            'Characters saved in the browser by the old version can be imported once after signing in.',
            'Bug reports and feature requests can be sent straight from the user menu.',
        ],
        fixes: [],
    },
];

window.OL_APP_VERSION = window.OL_CHANGELOG[0].version;
