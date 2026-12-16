# Answers to the 16 Dec 2026 handover questions

Juliano's answers, 17 Dec 2026. Update docs/spec.md when each item is built.

## Bugs that needed a decision

- **BUG-006, one Add photo button:** one button. On phones it opens a small menu: Take photo (Konbase's own camera, with several photos in a row and a note on each), Gallery, Files. On computers it opens the file window.
- **BUG-007, photo stamp:** rows in this order: project and address | date and time | location (folder path) | layer and mark on one row | note. The note row is left out when empty. New photos only; old stamps are part of the image.
- **BUG-008, stamp after a rename:** leave as is. A stamp records the name at the time the photo was taken. Nothing to build.

## RFI tracker

- **Logo:** none for now. Reports show the Konbase name and the project.
- **Internal updates:** none. Every update can go in a Full trail report.
- **Photos in the PDF:** small pictures in Full trail; file names only in Latest update.
- **Access:** same as marks. Can view looks and downloads reports; Can mark adds, edits, closes and reopens; only admins delete.
- **Still open:** the "With" field (who owes the answer) depends on the Excel register. Need its column headings.
