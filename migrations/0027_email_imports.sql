-- A setlist read from a forwarded email (docs/EMAIL_IMPORT.md), held until the sender opens Chordless and makes it, or for
-- a week. It is kept by the address it came from, not an account: the account that has that address (account_emails)
-- sees it when it reads, so an email sent before the address had an account is there once it signs in. The address is a
-- label, not a key (an account may come and go), so it is text with no foreign key.
-- A table, not a document: the Worker finds a person's imports by address and sweeps the old ones by date.
-- `body` is the parsed setlist (titles, keys, date, leader), as the reply email gives it; never a chart or a PDF.
-- Additive: nothing before this reads or writes it.
CREATE TABLE email_imports (
  sender_email TEXT NOT NULL CHECK (sender_email = lower(sender_email) AND sender_email <> ''),
  import_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (sender_email, import_id)
) STRICT;

CREATE INDEX email_imports_by_expiry ON email_imports (expires_at);
