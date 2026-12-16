# Konbase data model (Supabase)

A starting point for a fresh Supabase project. Adjust if building shows a better shape, but keep the rules in CLAUDE.md.

## Tables

### projects
- id uuid pk
- name text not null
- location text
- created_by uuid references auth.users
- created_at timestamptz default now()

### project_members
- project_id uuid references projects on delete cascade
- user_id uuid references auth.users
- No role (dropped 16 Dec 2026). A row only says the person sees this project; their role and ticks are on `company_members`. The company Owner sees every project without a row.
- primary key (project_id, user_id)

### markups
One uploaded drawing page.
- id uuid pk
- project_id uuid references projects on delete cascade
- reference text not null — the user's own name, e.g. "Block A Level 2"
- pdf_path text not null — storage path of the original PDF
- page_number int not null default 1
- page_width numeric, page_height numeric — PDF user-space size of that page
- preview_path text — rendered image of the page for thumbnails
- created_by uuid, created_at timestamptz default now()

### layers
- id uuid pk
- markup_id uuid references markups on delete cascade
- name text not null — Slabs, Columns, Walls, Stairs, Drainage, Services, or the user's own
- sort_order int not null default 0
- unique (markup_id, name)

### marks
- id uuid pk
- layer_id uuid references layers on delete cascade
- name text not null — e.g. "Pour 7", "C3"
- status text not null check (status in ('in_progress','done')) default 'in_progress'
- shape_type text not null check (shape_type in ('box','square','circle','shape','line','arrow','pen','text'))
- geometry jsonb not null — points in PDF user space, e.g. {"x":..,"y":..,"w":..,"h":..} or {"points":[[x,y],...]}
- label_text text — for the Text tool
- pour_date date
- notes text
- status_changed_at timestamptz, status_changed_by uuid
- created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now()

### mark_photos
- id uuid pk
- mark_id uuid references marks on delete cascade
- storage_path text not null
- taken_at timestamptz — from EXIF if present, else upload time
- width int, height int
- created_by uuid, created_at timestamptz default now()

### mark_files
- id uuid pk
- mark_id uuid references marks on delete cascade
- name text not null — user's name for it: "QA form", "Cube results", ...
- storage_path text not null
- mime_type text, size_bytes bigint
- created_by uuid, created_at timestamptz default now()

## Views

- `latest_marks`: marks joined to layer and markup (reference), with photo and file counts, ordered by greatest(created_at, updated_at) desc. Feeds the Latest list.
- `markup_progress`: per markup, count of marks done and in progress.

## Storage

Private buckets: `drawings` (PDFs and page previews), `photos`, `files`. Path pattern `{project_id}/{markup_id}/...`. Serve with signed URLs.

## Row level security

- A user can read anything in a project they are a member of. See "Roles" below for who can change what.
- Storage policies follow the same membership check using the project_id at the start of the path.

## Next number suggestion

For a new mark in a layer: take existing names in that layer matching "<word> <number>", find the most common word and the highest number, suggest "<word> <highest + 1>". No match: suggest "<singular layer name> 1" (Slabs → "Pour 1" by default for slabs, otherwise e.g. "Wall 1").

## Companies (added 10 Dec 2026)

- `companies` own `projects` (`projects.company_id`, required).
- `company_members` (company_id, user_id, role `admin` | `member` | `viewer`, perms text[]). Everyone except the Owner only sees the projects they are on (`project_members`), Admins too.
- `company_invites` (company_id, email, role, perms). Together with `project_invites`, turned into memberships by `accept_invites()` on sign in.
- Only company admins create projects. Anyone signed in can create a company and becomes its admin.
- A company always keeps one admin. Leaving a company removes its projects too. Being put on a project adds the person to its company as a member.
- `private.project_role()` and `private.project_perms()` are the one place access is decided; `public.my_project_access()` gives the app (role, perms).

## user_prefs

One row per person: `last_project_id` (the project they last opened, nulled if it is deleted). Konbase opens there on any device; the `kb_project` cookie is checked first on the same device. Each person can only read and write their own row.

## Roles and ticks (16 Dec 2026, migration `20261216230000_company_roles_and_ticks`)

Replaces the table below it. One role per person for the whole company; what they may do is their ticks (`company_members.perms`), the same on every project they see.

| Who | Projects | Ticks |
| --- | --- | --- |
| **Owner** (`companies.owner_id`) | Every project | All, always |
| **Admin** | Picked | All to start; can be taken off. Manages people and projects (`private.is_owner`). Cannot change their own row. |
| **Member** | Picked | `markups.download`, `markups.add`, `rfi.download` to start |
| **Viewer** | Picked | `markups.download`, `rfi.download` only (the trigger drops any other) |

| Tick | Lets them |
| --- | --- |
| `markups.download` / `rfi.download` | Download and reports. App only: anyone on a project can read its data. |
| `markups.add` | Add marks; change their own marks and add photos and files to them |
| `markups.status` | Change any mark's status, and add a mark as Done |
| `markups.others` | Change marks other people added (`private.can_change_mark`) |
| `markups.drawings` | Add and rename drawings, folders and layers; upload into the drawings bucket |
| `markups.delete` | Delete drawings, folders, layers, marks, photos and files; overwrite stored files |
| `rfi.update` | Add updates and their files |
| `rfi.edit` | Add RFIs and change their fields |
| `rfi.status` | Close and reopen (the `closed_on` field) |
| `rfi.delete` | Delete RFIs, updates and files |

- `private.can(project, perm)` is used by every policy. Triggers `check_mark_change` and `check_rfi_change` split status from other fields. `fill_perms` fills defaults on insert. `add_project_creator` puts whoever makes a project on it.
- On the day: both Admins kept every tick and were put on every project; the 7 "Can mark" people became Members with the defaults.
- Tested with a rolled-back script (Owner, Admin, Member, Member with extra ticks, Viewer, off project): 27 of 27 pass.

## Roles (15 Dec 2026, replaced above)

| Who | Can do |
| --- | --- |
| **Owner** (`companies.owner_id`, one per company, the creator until handed over) | Everything an Admin can, plus transfer the company (`transfer_company`) and delete it. Cannot leave, be removed or be made a non-admin. |
| **Admin** (`company_members.role = 'admin'`) | Every project in the company. Invite, change and remove people (not the Owner). Create, rename and delete projects. Delete drawings, marks, photos and files. |
| **Can mark** (`project_members.role = 'member'`) | Only the projects they are given. Add drawings, layers, marks, photos and files; change marks. No deleting, no team changes. |
| **Can view** (`project_members.role = 'viewer'`) | Only the projects they are given. Look only. |

Enforced in the database, not only in the app:
- `company_members_protect_owner` blocks removing or demoting the Owner; only `transfer_company` (Owner only) changes `owner_id` (column grants allow updating `companies.name` only).
- `keep_parent` triggers stop rows moving to another parent (project to another company, drawing to another project, mark to another layer, photo or file to another mark).
- Signed-out (`anon`) has no table or function access; nobody can `TRUNCATE`.

Pre-launch review (15 Dec 2026, migration `20261215130000_pre_launch_hardening`):
- `created_by` / `created_at` on markups, marks, photos and files, and `status_changed_by` / `status_changed_at` on marks, are set by the database. Nobody can fake or rewrite who did what.
- Stored files: Can mark adds new files only. Only Admins can overwrite or delete them. The app uploads with `upsert: false` and treats "already exists" as success, so a retry on poor signal never fails.
- A photo, file or drawing row must point at a path inside its own project; a drawing's `pdf_path` and `page_number` never change.
- Pending invites (other people's emails) are seen by Admins only.
- `accept_invites()` uses the confirmed email from `auth.users`, not the email in the sign-in token.
- A company is seen by its members and its Owner only.
- Tested with a rolled-back SQL script acting as Owner, Admin, Can mark, Can view, a company member with no projects, an outsider, an unconfirmed email and signed-out: 66 of 66 checks pass.

## profiles

`full_name` per person, typed by them once ("What is your name?" before any project screen). Only they can read or change their row; teammates see names through `company_people`.

## Admin edit and delete (15 Dec 2026, migration `20261215150000_admin_edit_delete`)

- `markups` and `layers` updates are admin only (Can mark still adds layers). A drawing's `pdf_path` can change (new revision) but must stay inside its project; `project_id` never changes.
- `public.drawing_files(markup_id, mark_id default null)` lists the stored files under `{project}/{markup}/[{mark}/]`, admins only, so the app can remove them after deleting rows (`src/lib/remove.ts`). Rows go first; cascades remove layers, marks, photos and files.
- Tested with a rolled-back script: 18 of 18 checks pass.


## Folders (16 Dec 2026, migration `20261216090000_folders`)

- `folders`: id, project_id, parent_id (null at the top, on delete cascade), name (1 to 60), sort_order, created_by, created_at. Names are unique per parent, ignoring case. A trigger keeps parents in the same project, stops loops and limits depth to 20. `project_id` cannot change.
- `markups.folder_id` references folders, on delete set null.
- RLS: members read, editors add, admins (`is_owner`) rename, move and delete.
- View `layer_progress` (security invoker): layer_id, markup_id, project_id, done_count, total_count.
- Mark geometry shapes can carry `width` (line thickness, PDF units) for Line and Pen.
- Photo notes are stamped on the image only. There is no note column on `mark_photos` yet.
- One layer name per location (migration `20261216120000_layer_names_per_location`): triggers on `layers` (insert, rename) and on `markups.folder_id` (move) refuse a layer name, ignoring case and spaces, that another drawing in the same folder already has (error 23505).

### Folders are admin only (16 Dec 2026)

Migration `20261216150000_admins_add_folders`: adding a folder now needs `private.is_owner(project_id)`, the same as renaming, moving and deleting. Members can still read folders.

## RFI (16 Dec 2026)

Migrations `20261216190000_rfis`, `20261216200000_rfi_priority` and `20261216210000_files_office_types`.

### rfis
- id uuid pk
- project_id uuid references projects on delete cascade. Never changes.
- ref text not null, 1 to 30 characters. Unique per project, ignoring case and outer spaces (error 23505).
- subject text not null, 1 to 200
- description text, up to 5000
- with_party text, 1 to 60 or null: who owes the answer
- priority text, `high` | `medium` | `low` or null
- issued_on date not null, required_on date, closed_on date (not before issued_on, error 23514)
- created_by, created_at set by the database; updated_at set on every change

No status or days column: both are worked out from the dates and the UK date (`src/lib/rfi.ts`).

### rfi_updates
- id uuid pk
- rfi_id uuid references rfis on delete cascade. Never changes.
- number int, set by a trigger (one past the highest on that RFI), unique per RFI. Never changes.
- body text not null default '', up to 5000. Empty when the update is files only.
- edited_at timestamptz, set by the trigger when the body changes
- created_by, created_at set by the database

### rfi_files
- id uuid pk
- update_id uuid references rfi_updates on delete cascade. Never changes.
- name text not null, 1 to 200
- storage_path text not null, `{project_id}/rfi/{rfi_id}/{update_id}/{file id}.{ext}`, in the `files` bucket. Must be inside the same project.
- mime_type text, size_bytes bigint
- created_by, created_at set by the database

### View
`rfi_list` (security invoker): every `rfis` column plus `update_count`, `latest_body` and `latest_at` (the newest update). Feeds the list and its Note column.

### Access
- Members read RFIs, updates and files.
- Can mark (`private.can_edit`) adds and changes RFIs and adds updates.
- Only the author edits an update (`created_by = auth.uid()`), and only while they can still edit the project.
- Files go only on your own update.
- Admins (`private.is_owner`) delete RFIs, updates and files. The app reads the stored paths first, deletes the RFI (cascades remove its updates and file rows), then removes the stored files.

### Storage
The private `files` bucket also takes Word (.doc, .docx), Excel (.xls, .xlsx), AutoCAD (.dwg) and emails (.msg, .eml), as well as PDFs and pictures. The app picks the type from the file ending, since browsers often give none for DWG and Outlook files.
