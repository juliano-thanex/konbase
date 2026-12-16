-- RFI attachments: let the files bucket also take Word, Excel, DWG drawings and emails.
-- Only the list of allowed file types changes. The bucket stays private, the 50 MB limit
-- stays, and no files, tables or access rules are touched.

update storage.buckets
set allowed_mime_types = array[
  -- as before
  'application/pdf',
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  -- Word (.doc, .docx)
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  -- Excel (.xls, .xlsx)
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  -- AutoCAD drawings (.dwg)
  'image/vnd.dwg',
  -- Emails: Outlook (.msg) and standard (.eml)
  'application/vnd.ms-outlook',
  'message/rfc822'
]
where id = 'files';
