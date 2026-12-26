# Family Database

A web app for browsing and editing a family history kept in Baserow, with a login for each person.

## How it works

- `public/` is the page. `server/worker.js` is a small Cloudflare Worker that serves it, signs people in, and passes their requests on to Baserow.
- The Baserow key is held in the Worker's database (D1) and never sent to a browser. Only requests for the two family tables are passed on.
- The owner invites people from Settings with a one-time link, as "Look only" or "Look and edit". The Worker enforces this, not just the page.
- Passwords are stretched in the browser (PBKDF2, 600,000 rounds) and only a salted hash of the result is stored.
- The first owner, and an owner who forgot the password, must give a Baserow key that can read the table in `PEOPLE_TABLE` (`wrangler.jsonc`).
- `docs/` is the old GitHub Pages address, which points people to the new one.
- It finds the `People` and `Census Records` tables by name, so they must keep those names and their column names.

## Rules it keeps when saving

- Only edited fields are sent. The row is read again first, and a field that changed in Baserow meanwhile is not overwritten without asking.
- Baserow does not mirror links within one table, so Parents/Children, Spouses and Other Relatives are always written on both people.
- Changing a name or birth year also updates the unique name (`First Last (b. 1895)` pattern, `#2` for repeats), census titles and calculated census ages.
- Brothers and sisters are worked out from shared parents. A person added here is not also written into siblings' Other Relatives.

## Working on it

    npm install
    npm test        # builds, then runs against an invented family, never real records
    npm run build   # src/ and fonts/ into public/
    npx wrangler deploy   # or push to main, once Cloudflare is connected to this repository

Fonts: Literata and Source Sans 3, under the SIL Open Font License (see `fonts/`).

## The family tree

`src/055-tree.js` draws the tree, family and fan views inside a shadow root (`src/tree/` holds its styles and markup). `src/025-tree-data.js` prepares its records from the rows in memory. Uncertain parents come from Baserow: a "Stepson" or "Stepdaughter" census entry, or a line in Needs Checking such as `Step-parent: Full Name (b. 1870)`.

This repository is public. Never add family names, notes, photos or keys to it.
