# Legacy · Athlete CRM

The team CRM for Legacy Sports Advisors: transfer portal board, high school recruiting, athlete profiles, deals, tasks, key dates and smart alerts.

- **App:** plain HTML, CSS and JavaScript (`index.html`, `css/`, `js/`). No build step, so GitHub Pages serves it as is.
- **Data and logins:** Supabase project `legacy-crm`. Every table is locked with row-level security, so the public key in `js/config.js` can't read anything without a team login.
- **Database setup:** `supabase/setup.sql` (already applied).

## Who sees what

| Role | Sees |
| --- | --- |
| Admin | Everything, and can change roles and access on the Team page |
| Agent | Everything except what an admin turns off |
| Intern | Everything except deal amounts and athletes' private details (unless an admin turns them on) |

The first person to sign up becomes the admin. Everyone after starts as an intern.

## Smart parts

- **Alerts** are generated every hour in the database: overdue tasks, athletes nobody has checked in with, deals ending in 30 days, late payments, visits and portal windows coming up, commitments without an announcement.
- **Quick update** turns a note like "Marcus has an official visit at SMU Friday. Harshit cut his highlights by Thursday." into an update, a task for Harshit and a key date.
- **AI assistants** (Claude, Mr. Malloy's assistant) can call the `add_update`, `add_task` and `athlete_snapshot` database functions while signed in as a team member.

## Running it locally

Open `index.html` through any static server, for example `python3 -m http.server`, then visit `http://localhost:8000`.
