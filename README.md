# Legacy ARM · Athlete Relationship Management

Legacy ARM (athlete relationship management) for Legacy Sports Advisors: transfer portal board, high school recruiting, athlete profiles, deals, tasks, key dates and smart alerts.

- **App:** plain HTML, CSS and JavaScript (`index.html`, `css/`, `js/`). No build step, so GitHub Pages serves it as is.
- **Data and logins:** Supabase project `legacy-crm`. Every table is locked with row-level security, so the public key in `js/config.js` can't read anything without a team login.
- **Database setup:** `supabase/setup.sql`, followed by migrations `v2` through `v10` in order. Apply `supabase/migration-v10-signed-contracts.sql` to add the signed-PDF path used by the free DocuSeal Basic workflow. Before using the new transfer-offer panel, apply `supabase/migration-v9-portal-offers.sql` in the Supabase SQL Editor. It adds team-shared offer records, keeps NIL amounts in a finance-permission-only table, and links recruiting visits to calendar dates to prevent duplicates.
- **Files:** private Supabase Storage bucket `athlete-files` (media and contracts).

## Who sees what

| Role | Sees |
| --- | --- |
| Admin | Everything, and can change roles and access on the Team page |
| Agent | Everything except what an admin turns off |
| Intern | Everything except deal amounts, contracts and athletes' private details (unless an admin turns them on) |
| Partner | Outside agencies like photographers. They only see the athletes an admin assigns and can only upload media for them |
| Pending | New sign-ups. They see nothing until an admin gives them a role |

The first person to sign up became the admin. Everyone after starts as pending until an admin approves them on the Team page.

## Athlete home

`athlete/` is a separate home page for athletes. An athlete signs in with one email and password. Today it has one section, their contract PDF with a question box; more sections (like athlete updates) can be added after it. Nothing from ARM loads there, and the database only lets an athlete login read its own published contract files (`supabase/migration-v5-athlete-contracts.sql`).

- From an athlete's Contract vault tab: add their login email, upload the PDF, choose Show it, and Preview what they see.
- The question box (edge function `contract-help`) only ever shows an answer an admin approved on the Contract answers page, word for word. Anything else becomes a task for the agent who uploaded the contract.
- `athlete/?demo` shows the page with a sample contract.

## Smart parts

- **Alerts** are generated every hour in the database: overdue tasks, athletes nobody has checked in with, deals ending in 30 days, late payments, visits and portal windows coming up, commitments without an announcement.
- **Quick update** turns a note like "Marcus has an official visit at SMU Friday. Harshit cut his highlights by Thursday." into an update, a task for Harshit and a key date.
- **Audible**, the in-app assistant, answers questions from Legacy ARM's own data: briefings, check-ins, school matches, deals, prospects, the week ahead.
- **School matches** blend ProgramFit scores (55%), staff relationship intel (25%), position need (15%) and NIL budget (5%).
- **Social score** blends engagement, 30-day follower growth and reach.
- **AI assistants** (Claude, Mr. Malloy's assistant) can call the `add_update`, `add_task` and `athlete_snapshot` database functions while signed in as a team member.

## Demo mode

Add `?demo` to the address to click around with fake data. `?demo=intern`, `?demo=partner` and `?demo=pending` show the other roles.

## Running it locally

Open `index.html` through any static server, for example `python3 -m http.server`, then visit `http://localhost:8000`.
