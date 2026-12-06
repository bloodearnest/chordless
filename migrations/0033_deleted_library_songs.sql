-- Existing library songs are active. A deletion advances the song's existing version and
-- retains its metadata and R2 references so another device can recognise it and it can be restored.
ALTER TABLE library_songs ADD COLUMN deleted_at TEXT CHECK (deleted_at IS NULL OR deleted_at <> '');
