# Konbase spec — agreed 10/12/2026

## The app's jobs
Upload a drawing as a PDF, mark up progress on it, and keep each mark's photos and files (QA forms, cube results, delivery tickets and so on) in one place.

Since 16 Dec 2026, also track each project's RFIs (requests for information) and report them. See "RFI" at the end.

## Structure
Project > Markup (an uploaded drawing page with the user's own free-text reference, e.g. "Block A Level 2") > Layers > Marks.

- The section is called **Markups** (icon: drawing sheet with a pen).
- No building or floor setup. The reference is typed on upload; references used before are offered as tap-to-reuse buttons.
- Layers per markup: Slabs, Columns, Walls, Stairs, Drainage, Services, or the user's own. Chosen on upload; more can be added later.
- Opening a layer shows only that layer's marks.

## Screens (see design/)
- Loading: logo with the three dots rotating.
- Sign in: work email, magic link, or "I have an 8-digit code" (Supabase sends 8 digits; the code step shows when the email was sent, and the email shows the code in a box that selects in one tap). Tip to add to home screen.
- **Staying up to date (16 Dec 2026, BUG-009):** when the app comes back to the front after 15 seconds or more away, or the signal comes back, it loads the latest marks, photos and documents in place, without closing the app. It waits while someone is drawing or changing a mark, typing in a field, making a download or still uploading, and catches up as soon as they finish. It also checks whether a new version of Konbase is out and, if so, shows "New version, tap to update" at the top; tapping it reloads the app. It never reloads by itself.
- Projects: project cards (markups count, done, in progress). New project button.
- New project: name, optional location. Then straight to adding a drawing.
- Markups: **Latest** feed at the top (every mark across all markups, newest first: photo, name, status, layer · reference, date, photo count, file count; tap to open). **All markups** list below (reference, layers, progress bar done/in progress). Search by location (shown as soon as there is one drawing; words match in any order). Add drawing button.
- Add a drawing: pick PDF and page, type reference (earlier ones offered), choose layers.
- Markup: reference and "x of y done" at top, layer tabs with counts (+ to add a layer), the drawing with only the open layer's marks, status counts, "Add a mark to <layer>" button. Tap a mark to open it.
- Draw a mark: top bar shows "<layer> · <suggested name>". Tools (15 Dec 2026, cut to one row): Box, Shape, Line, Pen, Text, plus Undo. Older Square, Circle, Polyline and Arrow marks still show and can be adjusted. Cancel / Done.
- Labels on the drawing: the mark always shows; its label (reference, then date) shows only when the mark is big enough on screen to carry it, and labels never overlap (bigger marks win). Zoom in to see more. The selected mark always shows its label.
- Mark details: status pill (In progress or Completed), name (empty; the next number shows as faint grey placeholder text, never filled in), pour date (default today), photos (one Add photos button: on phones a small menu of Take photo, Gallery and Files; on computers the file window (16 Dec 2026, BUG-006). After each camera photo a full screen shows the photos taken so far with Take another and Done, so several can be taken in a row), Files (add PDF or photo, then name it), notes. Save.
- Open a mark: name, switch, reference · layer, poured on date, photos grid, files list (name, type, date, Open), Edit details, Add photo or file.
- Web: same flows. Side menu (Markups, Members), markup screen with the details panel on the right, drop zones for photos and files.

## Status
- A status pill on every mark: tap it to pick In progress or Completed (16 Dec 2026; was a switch, and Completed was called Done). On the mark card the pill sits at the top right of the Reference section; there is no separate Status section. The reference has a pen button beside it to edit the mark, and the date sits under the location. The user changes it any time, either way. Nothing required first. New marks start In progress.
- Orange dashed = in progress. Green solid with a tick = done.

## Later (not now)
- Exports and progress reports.
- Number suggestion for columns, which are named from the drawing (C1, C2a).

## Agreed changes (14 Dec 2026)

- A drawing's free-text reference is called its **Location** (Block A Level 2, Drainage sheet 1). Stored in `markups.reference`.
- A mark's name is its **Reference** (Column 4, Pour 7, FC-12). Unique within one layer of one drawing; the location makes it unique across the project.
- Adding a mark: draw, then three short steps: 1 Reference (with status, date, optional note), 2 Photos, 3 Documents. Only the reference is needed; photos and documents can be skipped.
- Opening a mark shows the **Mark card** with sections: Reference, Status, Photos, Documents. Photos and documents can be added straight from the card. A document can be a picked file (PDF or photo) or a **pasted picture**, for example a screenshot of cube results or a copy from Bluebeam: press Ctrl+V or Cmd+V on the Mark card or in step 3, or pick Paste from clipboard under + (Add a document in step 3). The picture shows as a preview with the same name choices before it is saved, and goes through the same offline-safe upload. Pasting text into a name or note works as normal (16 Dec 2026, BUG-005).
- The current layer is always shown on the drawing as a floating pill; one tap lists the layers to switch. While drawing it shows the layer the mark is going on.
- Dates are picked from a big calendar with Today and Yesterday buttons.
- Team (people and access) lives under the profile button, not beside the markups.
- Layers stay as the tab row at the top of the drawing (the floating pill was dropped).
- Every photo is stamped along the bottom when saved, in rows: project name and address (the project's location), date and time (taken, or added if the phone gives no time), location, "Layer · Mark" (16 Dec 2026, BUG-007), then the note. The Konbase logo and name sit bottom right, on the reference line only.
- The project opens on a **Dashboard** (updated 16 Dec 2026): four totals, **Marks done**, **Marks in progress**, **Open RFIs** (overdue included, as in the Open view) and **Overdue RFIs**; tap one to see what it counts. Below, **Activity**: marks and RFIs together, newest first. An RFI row shows its ref, status, subject, the date of its latest update, how many updates and the start of the latest; tap it to open the RFI. **Markups** is its own page listing only the drawings, each with its location in large type. Side menu on desktop, a Dashboard | Markups switch on phones. Back from a drawing goes to Markups.
- Roles (16 Dec 2026): one role per person for the whole company. **Owner** (one per company; does everything on every project; cannot leave until they transfer the company, and only they can transfer it), **Admin** (manages people and projects; every tick to start), **Member** (only what is ticked), **Viewer** (looks only; Download and reports ticked to start). Full table in docs/data-model.md.
- Tick boxes, the same on every project the person sees. **Markups**: Download and reports; Add marks, photos and files to their own marks; Change a mark's status; Change marks other people added; Add drawings, folders and layers; Delete. **RFI**: Download and reports; Add updates; Add and edit RFIs; Close and reopen RFIs; Delete. A Viewer only has the two Download ticks.
- The Owner and Admins pick which projects each person sees, Admins too. Buttons a person has no tick for are hidden.
- Removing someone or transferring the company is confirmed on the card, never with a browser pop-up.
- Everyone gives their full name once, on first sign-in. The Team list shows name, email, role and how many projects (the Owner: every project).
- The Team page opens on the list of people. **+ User** floats at the bottom right (the shared AddButton) and opens Invite someone in three steps, one question each: 1 their email, 2 their role (the ticks fold away under "What they can do, 3 of 11 ticked"; tap to open and change any), 3 which projects they see, then Send invite. Back goes a step back. After sending: Done or Invite someone else. **Manage** on a person opens their card: Role and ticks (change), Projects (remove from one, add to one), Remove from company. An Admin cannot change their own card; the Owner can. The Owner's own card has Transfer the company instead.
- **Download (15 Dec 2026):** a Download button on the drawing (top right) offers Just this mark, All of this layer, or The whole drawing; the Mark card has Download {reference}. It makes one ZIP on the device. The ZIP is named `{Location}`, `{Location} - {Layer}` or `{Location} - {Layer} - {Reference}` and has no top folder inside, so unzipping makes a folder with the ZIP's own name, even if the person renamed it when saving. One mark gives its own folder: card, `{Location} - {Reference} on drawing.pdf` (the full sheet with only that mark on it, so it is clear where it falls; 16 Dec 2026, BUG-004), Photos and Documents; one layer gives that layer's markup, spreadsheet and a folder per mark; the whole drawing is laid out as below, with `{Location}/` standing for the folder made when unzipping:
  - `{Location}/{Layer}/{Location} - {Layer}.pdf` (one markup per layer: the original page with only that layer's marks, in their colours, references on tags)
  - `{Location}/{Location} - all marks.csv` (one row per mark, for filling a QA platform)
  - `{Location}/{Layer}/{Reference}/{Reference} - card.pdf` (one page: status, dates, who, notes, a crop of the drawing, small photos, documents)
  - `{Location}/{Layer}/{Reference}/Photos/{Reference} - 1.jpg` and `Documents/{Reference} - QA form.pdf`
  On phones Save opens the share sheet (Files, email, WhatsApp); on computers it downloads. Needs the Markups Download tick.

## Editing and deleting (15 Dec 2026; since 16 Dec by tick: Drawings to change, Delete to delete)

- Drawing page: an Edit button (next to Download) opens Edit drawing: rename the location; rename or delete a layer (not the last one); Upload a new revision; Delete this drawing.
- New revision: pick the newer PDF and page. Marks, photos and documents stay where they are. If the new page is a different size or shape, Konbase warns that marks may not line up and asks again. The old PDF is removed.
- Mark card: Delete {reference}. Photo viewer: Delete. Document row: bin button.
- Every delete asks first in red ("It cannot be undone. Download it first if you need a copy.") and removes the stored photos and files too.
- People without the tick never see these buttons, and the database refuses them anyway.


## Folders, drawing screen and camera (16 Dec 2026)

- **Folder tree.** Markups is a tree, not cards: folders (like Block A1, then Level 7) hold drawings, and each drawing's layers (Slabs, Columns...) sit under it with a done/total count. A folder with one drawing shows its layers straight away. Search filters by block, level or location. Anyone who can edit adds folders; admins rename, move and delete them (only when empty). The same tree is the side bar on the drawing screen (desktop) and a drawer on phones, so the current layer is always shown and switching is one tap.
- **Add a drawing** picks a folder (or makes a new one). The location follows the folder path until typed over. After saving, a "Drawing saved" screen offers Open the drawing or Add another drawing, and the form always starts empty again.
- **Labels** sit in the middle of each mark at the drawing's own text size (just above it when the mark is too small, or where someone placed them); small or crowded labels hide until you zoom in. Each area has a coloured edge (orange dashed for in progress, green solid for done) inside a thin white line, so touching pours stay apart.
- **Tools:** Box, Shape, Line, Pen, Text. Line is a highlighter polyline with Thin, Medium or Thick. Corner dots are small, with a bigger invisible grab area and a magnifier under the finger. Shape fills from its third corner and grows with each new one; tap the first dot (or press Enter) to close it. Line finishes by tapping its last dot (or Enter). A dot only drags after the finger moves a little, so a slightly shaky tap still closes or finishes (16 Dec 2026, BUG-001).
- **Phones:** the drawing fills the screen. Small floating controls (back, breadcrumb, menu, status, Mark) hide with a tap on empty drawing. Drawing mode shows a slim tool dock. Naming a mark uses a sheet that keeps the drawing visible, zoomed to the new mark (beside it in landscape).
- **Camera:** stays open until Done. Shows the mark and location at the top and the photo count top right, thumbnails along the bottom. A note can go on each photo; it clears after each photo unless "Keep for the next photos" is on. The note is stamped on the photo as the last row. If the live camera is blocked, the phone's own camera is used.

### Locations change (16 Dec 2026, later)

- Folders are the **locations** (Location > sub-location > layers). There is no separate Location field: a drawing's stamp is its location path ("A1 - Level 7"), plus a drawing name only if it needs one (like DR-101 in Drainage).
- On desktop the locations sit under Markups in the side menu on every project screen, including the drawing screen. The open location is tinted and the open layer filled, so you always see where you are.
- Upload a drawing from a location's dots ("Upload a drawing here"). The form shows the location with a Change picker laid out like the side menu.
- Drawings with no name of their own put their layers straight under their location. Two drawings on one level read as one list of layers (Slabs and Columns from drawing 1, Walls and Stairs from drawing 2); each layer opens its own drawing. A layer name used on both says which sheet.

### Locations, final rules (16 Dec 2026)

- Uploading only happens from a location's dots menu ("Upload a drawing here"), on any location at any level. There is no separate Add drawing button.
- Every drawing in a location puts its layers straight under that location. Each layer opens its own drawing.
- One layer name per location: a second Slabs in the same location is not allowed. The upload form greys out names already used there, and the database refuses them too (Add a layer, renaming a layer, or moving a drawing into a location).
- Admins can move a location into another one, or back to the top, from its dots menu.
- New drawing flow: tap the location's dots, then **Drawing** (or "+ Drawing" on an empty location). The screen shows the location under the title, then the PDF and the layers. No location or name to type: the drawing is stamped with the location path. Dots menu items are equal tiles with an icon and one word: Drawing, Folder, Rename, Move, Delete.
- No "+" rows in the tree. Everything is in the dots menus. Markups' dots: **Folder** (a new top folder). A location's dots: **Drawing** (upload here), **Manage** (when it has drawings), **Folder**, and for admins **Rename**, **Move**, **Delete**.
- **Manage** lists the location's drawings (Drawing 1, Drawing 2), each with its layers and mark counts. Tiles per drawing: **Layer** (add one, editors), **Revision** and **Delete** (admins). Admins rename or delete a layer with its pencil and bin. The one-name-per-location rule applies. Admins also move drawings and layers up and down with arrows; the order is saved and the side menu shows it for everyone. A new drawing goes to the end of its folder (16 Dec 2026, BUG-003).

## Tidy up: one Manage card per folder (16 Dec 2026)

- We call them **folders** everywhere on screen. A folder is a place on site (a block, a level, Drainage).
- The side tree reads **Folder > Layer > Mark**. Each level is indented with a guide line. Layers have a layer icon; marks have a small orange or green diamond. Tap a mark to open its card straight away (the drawing opens behind it, zoomed to the mark).
- No search box.
- A folder's dots show three tiles: **Folder** (new folder inside), **Move** (admins), **Manage**.
- **Manage** is one card with everything for that folder:
  - **Name**: rename the folder (admins).
  - **Drawings**: **+ Drawing** uploads to this folder. Each drawing lists its layers (rename, delete) with tiles **Layer**, **Move**, **Revision**, **Delete**.
  - **Delete folder** (admins, empty folders only).
- The drawing screen no longer has an Edit button; that all lives in Manage.
- The add button inside a layer just says **+ Mark**.

## Mark view and lighter screens (16 Dec 2026)

- **Mark labels** are part of the drawing, like its own text: 1/160 of the page's long edge. Zoomed out they shrink with the drawing; zoomed in they stop growing at about 15px, so a small mark such as a column stays visible. A label too big for its mark sits just above it instead of covering it. On a mark's page, **Label** lets anyone who can edit drag the label and make it bigger or smaller, then Save; Reset puts it back to automatic. The place and size are saved with the mark in PDF user space, and downloads use them. Downloads otherwise draw labels at the same 1/160 size, above the mark when it is too small to hold one (16 Dec 2026, BUG-002).
- **Opening a mark** (tap it on the drawing, or pick it in the side tree) opens the mark on its own page: a back arrow to the layer, the drawing zoomed to that mark with only that mark shown, then its details. Back, or picking a layer, returns to the drawing.
- **Side tree highlight:** only the exact place you are is highlighted in deep indigo: the mark if one is open, otherwise the layer. Folders are not highlighted.
- **Dots menus** (folders and Markups) open a small floating card with a list: Folder, Move, Manage. Tap outside or pick one and it closes.
- **Mark card:** Photos has one round camera button in its header: on phones it offers Take photo (Konbase's camera), Gallery and Files; on computers it opens the file window (BUG-006). Documents has one round + button that offers Upload a file or Paste from clipboard. Download and Delete sit side by side with one word each.
- **Desktop layer view:** no right panel. The drawing uses the full width and **+ Mark** floats at its bottom right. The right panel only appears while drawing, naming or editing a mark.
- **Dots are for admins only.** Only admins see the dots on Markups and on folders (Folder, Move, Manage). Editors and viewers see the tree and open layers and marks; editors still add marks, photos and documents.
- **Moving or renaming a folder** keeps everything inside it as it is: sub-folders, drawings, layers and marks. The app also updates each drawing's reference to the new path (A1 - LEVEL 7 moved under BLOCK A becomes BLOCK A - A1 - LEVEL 7), so photo stamps and downloads show the new place.
- **Reorder folders:** a folder's dots also have **Up** and **Down**, to move it one place among the folders next to it. Up is hidden on the first one, Down on the last.
- **Manage window:** titled **Manage**, with the folder name and its full path below. On a phone it fills the screen; on a laptop it is a wide window with drawings side by side. Each drawing has **Preview**, which opens the sheet in its own window on top (pan and zoom, close to carry on managing, Open to go to it).
- **Dashboard Activity** (was Latest): one card per mark or RFI, stacked as rows with space between, newest first, on phone and laptop. Each row's picture is a crop of the drawing with the mark drawn on it, so you see where it is. Rows are easier to read than cards.
- **Manage drawings:** listed one under another as rows, not side by side.
- **Markups in the side menu:** tapping Markups opens and closes the folder tree (remembered on the device). It has no dots. Admins add a top folder with **+ Folder** under the last folder, on the side menu and on the phone's Markups page.
- **Photo stamp:** lines in order: project and address, date and time, location, layer and mark on one row, then the note at the bottom (BUG-007). A rename does not change photos already taken (BUG-008, decided 16 Dec 2026). The note wraps within the left half of the photo (up to 5 lines) so it never runs into the logo. The Konbase logo is bigger (two lines tall) and sits bottom right.

## RFI (agreed 16 Dec 2026)

Why: RFIs were tracked in Excel. The information was right but slow to keep and to report. The tracker does two jobs quickly: tracking RFIs and reporting them. It matches the rest of Konbase, and each button is a symbol and one word.

### Side menu
- **RFI** is a main item below Markups, with a speech-bubble icon. It opens and closes like Markups (remembered on the device) and shows live counts: **All**, **Overdue**, **Open**, **Closed**.
- On phones, RFI is the third tab next to Dashboard and Markups, and the views are chips with their counts.

### Status
- Worked out from the dates, never typed. **Closed**: has a closed date. **Overdue**: not closed and past the required date (UK date). **Open**: everything else not closed; with no required date it stays Open; due today is still Open.
- The Open view and Open report include overdue RFIs, which keep their Overdue status.
- **Days open**: from the issued date to today, or to the closed date once closed.
- Colours: Overdue red, Open orange, Closed green. Row tints stay light.

### List
- Columns: Ref, Subject, Description, With, Priority, Issued, Required, Closed, Days, Status, Note. Narrower screens drop columns: With and Priority first, then Description. Description is left out when no RFI on the project has one.
- Note shows the latest update and its date, cut to two lines.
- **Search** matches the ref, subject, description, With, priority and latest note, words in any order. **Sort** by any column (tap again to reverse, a third time to go back to the default). Default order: overdue, open, closed, oldest first in each.
- On phones each RFI is a card: ref, status, days, subject, dates, then the latest note.
- Clicking an RFI opens it in a side panel, so the place in the list is kept, and the list narrows to Ref, Subject, Days and Status. The open RFI is in the address (`?rfi=`), and Back closes it. On phones the panel fills the screen.

### Add an RFI
- **+ RFI** (Add and edit RFIs tick) floats at the bottom right, like + Mark, on phones and desktop. It hides while an RFI is open or being added. Ref, Subject and Issued are needed. Ref starts empty with the cursor in it; the next ref shows only as faint grey placeholder text. The next ref is suggested: one past the highest number in the series of the most recently issued RFI (AC-025 gives AC-026), and it can be changed. A ref already used on the project is refused.
- Issued defaults to today and cannot be in the future. Required has **7 days** and **14 days** quick picks.
- **With** (who owes the answer, with names used before offered), **Priority** (High, Medium, Low, or none) and **Description** (the question) are optional.

### RFI panel
- Top: back (✕ on desktop), the status pill and days open. Tap the pill to pick **Open** or **Closed**: Closed sets the closed date to today, Open clears it. Overdue shows on the pill but comes from the dates.
- Ref, subject, dates, With, priority and description: click any to edit; Enter or leaving the field saves, Escape cancels. The closed date can be changed after closing.
- **Download** and **Delete** at the top right, on the row with the back button, status and days, as on a mark. On phones and in the desktop side panel they are round icon buttons; a wide panel shows the words. Download gives a ZIP named "216 - Crayford - AC-012.zip": the RFI as a PDF ("AC-012 - RFI.pdf": every detail, the full trail, small pictures) and every attached file in a Files folder, named after its update ("Update 2 - Gully.jpg"). Delete (admins only) asks "Delete AC-012?" with **Delete for good** and **Keep it**; its stored files are removed too.
- Escape closes the panel, except while typing in a box, so a half-written update is never lost.

### Notes trail
- The update box sits at the top of the trail and stays in view. Type, attach, **Save** (or Ctrl+Enter / Cmd+Enter).
- One round **+** for attachments, the same as a mark's Documents: **Take photo** (phones), **Upload a file**, **Paste from clipboard**. Ctrl+V or Cmd+V also pastes, and files can be dropped anywhere on the panel; a "Drop" outline shows while dragging.
- Files allowed: PDFs, pictures (JPEG, PNG, WebP, HEIC), Word, Excel, DWG and emails (.msg, .eml). Anything else is turned away before Save with a message.
- An update can be text only, files only, or both.
- Updates are numbered; the latest has the highest number and sits on top. Only the latest shows; the rest fold under **Earlier** with a count. Each is its own card: number, who, date and time, text, then attachments.
- Photos show as thumbnails that open full size (shrunk on the device first, no stamp). Other files show a file symbol and their name, and download when tapped.
- An update is never replaced. People can edit only their own; an edited update says "edited".
- Attachments use the offline upload queue, so they upload when the signal comes back; waiting photos show faded with "Uploading".

### Report
- One **Report** button on the list. Choose **All**, **Open** or **Overdue** (it starts on the view already open; Closed starts on All) and **Latest update** or **Full trail**.
- The preview shows the real PDF pages. **Download** saves the PDF (on phones, the share sheet); **Copy** gives the same report as plain text for an email.
- The PDF (A4): company name and project, report date, totals for the project (Open including overdue, Overdue, Closed), then each RFI as a card: number, ref and subject, status, issued, required, closed, days open, With and priority when set, and the description so an outside reader knows the question. Its updates sit inside as numbered cards, latest first. Photos show as small pictures; other files are listed by name. A card that does not fit carries on to the next page. Footer: "Made with Konbase" and page numbers.
- Every note can be sent; there are no internal notes.
- No company logo yet (decided 16 Dec 2026); the company name stands in.

### Access
- By tick (16 Dec 2026): Add updates; Add and edit RFIs; Close and reopen; Delete; Download and reports (the Report button and Download).

### Crayford register
- The "216 - Crayford" project was filled from the Excel register on 16 Dec 2026: 75 RFIs and 77 updates. The Excel had no block or description columns; Block was dropped, and Priority was added instead of a category.

## Same everywhere (agreed 16 Dec 2026)

Every feature works the same way for the same job, so people learn it once.

- **Status**: a coloured pill. Tap it and a small menu lists the statuses, the current one ticked. Marks: **In progress** (orange) or **Completed** (green, stored as `done`). RFIs: **Open** or **Closed**; **Overdue** shows on the pill but comes from the dates. Can view sees the pill only. This replaces the marks' In progress | Done switch and the RFI Close / Reopen buttons.
- **Add the main thing**: **+** and one word (**+ Mark**, **+ RFI**), indigo, floating at the bottom right of the work area on phones and desktop.
- **Add files**: one round **+** with a small menu: **Take photo** (phones only), **Upload a file**, **Paste from clipboard**. Ctrl+V or Cmd+V and dropping files work where files can be added. Used on a mark's Documents, the new-mark form and RFI updates. A mark's Photos keep their own camera button (Konbase's camera with the stamp).
- **Download one item**: **Download** and **Delete** side by side at the top right of the item, on the same row as its back button (16 Dec 2026; were at the bottom). Icons only where the row is narrow. On a mark they sit above the drawing, beside the back pill. Download gives a ZIP with the item as a PDF and its files in folders (a mark: card, drawing, Photos, Documents; an RFI: the RFI PDF and Files). Delete (admins) asks "Delete X?" with **Delete for good** and **Keep it**.
- **Report**: a **Report** button in the page header. Pick what to include, see a preview, then **Download** (PDF) or **Copy** (plain text for an email). RFIs have one; Markups reports are still for later.
- **Small menus** (dots, +, status) all open the same small card and close when you pick, tap outside, scroll or press Escape.
- **Delete**: a pop-up in the middle of the screen, "Delete X?" with what goes with it and "It cannot be undone", then Keep it / Delete for good. On success it closes and a short green message says "X deleted". Used for marks, photos, documents, drawings, layers, folders and RFIs.
