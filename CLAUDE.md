# Konbase

Konbase is a construction progress markup app. A user uploads a drawing as a PDF, marks up progress on it (pours, columns, walls, stairs, drainage, services), and keeps each mark's photos and files (QA forms, cube results, delivery tickets) in one place.

Each project also has an **RFI tracker** (added 16 Dec 2026): a register of requests for information with a trail of updates and a report to send. See "RFI" in `docs/spec.md`.

Those are the app's two jobs. Do not add features beyond `docs/spec.md` without asking.

- Domain: konbase.com
- Installed on phones as a PWA, and used on desktop in the browser.
- Users are site people, often not confident with tech. Big touch targets (44px minimum, main buttons 56–60px), plain words, one obvious next step per screen.

## Read these first

- `docs/spec.md` — what the app does, screen by screen. The source of truth.
- `docs/data-model.md` — tables, storage and access rules.
- `docs/brand.md` — colours, logo, buttons, loading animation.
- `design/phone/*.html` and `design/web/*.html` — the agreed screens. These are design-tool files, not working pages: read the inline styles for exact colours, sizes, radii and spacing, and the `<script>` block at the bottom for the sample data each screen shows. Match them closely.
- Live design canvas (phone and web pages): https://claude.ai/artifact/FRwFt8PRWYgz6nM8zk7k1D

## Stack

A fresh build. Nothing is carried over from the old Lovable version: no code, no data, no backend. Only the domain konbase.com is reused.

- Next.js (App Router, TypeScript), Tailwind CSS.
- Supabase (new project, London region): Auth (email magic link plus 8-digit code), Postgres, Storage, row level security.
- PDF rendering with pdf.js (`pdfjs-dist`). Marks drawn as an SVG layer over the rendered page.
- PWA: web app manifest, service worker, installable on iOS and Android. Camera via `<input type="file" accept="image/*" capture="environment">`.
- Hosting: Vercel, custom domain konbase.com.

## Rules that matter

- **Marks are stored in PDF page coordinates (PDF user space), never screen pixels.** Zoom, pan, rotate and screen size must never move a mark relative to the drawing.
- Status has two values, `in_progress` or `done`, picked from the status pill (see "Same everywhere"). The user can change it any time. Nothing (files, photos) is required first.
- Status sets the colour. In progress: orange #F08A3E fill at about 50%, dashed outline. Completed (stored as `done`; shown as "Completed" since 16 Dec 2026): green #2E9D5B fill at about 42%, solid outline, tick on the label. Users do not pick colours.
- A new mark's name is suggested from the layer: next number after the highest existing one (Pour 6 exists, suggest Pour 7). The suggestion is only faint grey placeholder text in an empty box, never filled in (16 Dec 2026): users typed their own after it and got two references. The same for a new RFI's ref.
- Adding a mark from inside a layer takes the markup and layer automatically. Never ask "what are you marking?".
- Opening a layer shows only that layer's marks.
- Files are named by the user (suggested names: QA form, Cube results, Delivery ticket).
- UK English in all copy. No em dashes, no emojis.
- Photos and files go to Supabase Storage in private buckets, served with signed URLs.
- Uploads must survive a poor site signal: compress photos on the device before upload (long edge about 2000px), show progress, retry on failure.

### Same everywhere (agreed 16 Dec 2026)

Every feature (Markups, RFI and any added later) uses the same controls for the same jobs. Reuse them; never build a one-off.

- **Status**: `StatusPick` (`src/components/status-pick.tsx`). A coloured pill; tap it for a small menu of the statuses, the current one ticked. Without the status tick you see the pill only.
- **Add the main thing**: `AddButton` (`src/components/add-button.tsx`). + and one word (+ Mark, + RFI), indigo, floating at the bottom right on phones and desktop.
- **Add files**: `AddFiles` (`src/components/add-files.tsx`). One round + with Take photo (phones), Upload a file, Paste from clipboard. Ctrl+V and dropping files also work.
- **Download one item**: Download and Delete side by side at the top right of the item, on the same row as its back button (16 Dec 2026; were at the bottom). Icons only where the row is narrow. Download gives a ZIP: the item as a PDF plus its files in folders. Delete asks "Delete X?" with Delete for good / Keep it.
- **Report**: a Report button in the page header, preview first, then Download (PDF) and Copy (plain text).
- **Delete**: every delete asks in the `ConfirmDelete` pop-up (`src/components/confirm-delete.tsx`): "Delete X?", what goes with it, "It cannot be undone", Keep it / Delete for good. On success it closes and a green message ("A4030 deleted") shows for a few seconds (`notify()`, `<Notices />` in the root layout). Nothing else happens.
- Small menus are `DotsMenu` (`src/components/dots-menu.tsx`).

### Roles and ticks (agreed 16 Dec 2026)

- One role per person for the whole company: **Owner** (`companies.owner_id`, everything, every project), **Admin**, **Member**, **Viewer**.
- What someone may do is their ticks (`company_members.perms`), the same on every project they see. Markups: Download and reports, Add (own marks), Status, Change others' marks, Drawings (drawings, folders, layers), Delete. RFI: Download and reports, Add updates, Add and edit, Close and reopen, Delete.
- Admin starts with every tick, Member with Download (both) and Add marks, Viewer with the two Download ticks only. Ticks can be taken off or added.
- The Owner and Admins pick which projects each person sees, Admins included. Only they manage people. Admins cannot change their own row; the Owner can.
- The app reads access with `myAccess()` (`src/lib/supabase/role.ts`) as one `Can` object (`src/lib/roles.ts`). Hide a button the person has no tick for; the database refuses it anyway.

### RFI rules

- An RFI's status is worked out from its dates, never stored: Closed if it has a closed date, Overdue if not closed and the required date is before today (UK date), otherwise Open. Due today is still Open. Days open run from issued to today, or to the closed date.
- The Open view and report include overdue RFIs. Default order: overdue, open, closed, oldest first in each.
- Updates are numbered and never replaced. People edit only their own; an edited update says "edited". Both are enforced in the database.
- Who does what on RFIs is set by the RFI ticks (see Roles): Add updates, Add and edit RFIs, Close and reopen, Delete, Download and reports.
- RFI attachments go through the same offline upload queue as mark photos (`src/lib/upload-queue.ts`, `table: "rfi_files"`), into the `files` bucket under `{project}/rfi/{rfi}/{update}/`.

## Build order

1. Project setup: Next.js, Tailwind with the brand tokens, Supabase client, PWA manifest and icons from `public/logo.svg`.
2. Database migration and RLS from `docs/data-model.md`. Storage buckets.
3. Sign in (magic link and code), projects list, new project.
4. Add a drawing: PDF upload, page picker, free-text reference with earlier references offered, layers.
5. Markup screen: pdf.js render, pan and zoom, layer tabs, marks drawn from the database.
6. Drawing tools: Box, Square, Circle, Shape (tap corners), Line, Arrow, Pen, Text, Undo. Drag corners to adjust.
7. Mark details: In progress | Done switch, name, pour date, photos, files, notes.
8. Markups home: Latest feed (all marks, newest first) and All markups list with progress bars.
9. Desktop layouts (design/web).
10. Offline queue for photos taken with no signal.
11. Deploy to Vercel and connect konbase.com.

Later, not now: exports and progress reports for markups.

The RFI tracker was built after this order, on branch `feat/rfi`, in six steps: migration; side menu and list; add, panel, edit, close and reopen; notes trail with attachments; report; phone and desktop check.

## Ways of working

- Work in small steps. After each step, run it and check it in the browser at phone width (390px) and desktop width (1440px).
- Ask before adding a dependency that is not in the stack above.
- Keep secrets in `.env.local`. Never commit them.
