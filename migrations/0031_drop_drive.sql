-- Google Drive is gone (docs/CENTRAL_STORAGE.md, step 10), and with it what only Drive used. Roll forward only: back up first (`just db-backup`).
--
-- Dropped tables (nothing in the Worker reads or writes them since the code that did was removed):
--   account_drive          the account's encrypted Google refresh token, for Drive
--   team_credentials       a Drive team's owner's token, kept for the team
--   team_refs              the refs of a Drive team's files the Worker had shown
--   team_invites           a Drive team's invitations (a church's are `church_invites`, 0029)
--   team_events            the log of a team's licence and member changes: no history of either is kept
--   team_members           a Drive team's members (a church's are `church_members`; the church adopt route that read it is removed)
--   space_setlist_songs, space_setlists, space_songs, space_people, space_pad_sets
--                          what a Drive-era team kept of its setlists, songs, people and pad sets, now `setlists`,
--                          `library_songs`, `churches` members and `libraries.pad_sets`; the one-off move into a
--                          church (docs/CUTOVER.md) copied them
-- Children first: `space_setlist_songs` points at `space_setlists`, which point at `teams`.
DROP TABLE space_setlist_songs;
DROP TABLE space_setlists;
DROP TABLE space_songs;
DROP TABLE space_people;
DROP TABLE space_pad_sets;
DROP TABLE team_refs;
DROP TABLE team_credentials;
DROP TABLE team_invites;
DROP TABLE team_events;
DROP TABLE team_members;
DROP TABLE account_drive;

-- Dropped columns of `teams`: where a Drive team's files were, whose token reached them, which token it was, and where the data was kept
ALTER TABLE teams DROP COLUMN root_ref;
ALTER TABLE teams DROP COLUMN credential;
ALTER TABLE teams DROP COLUMN storage;
ALTER TABLE teams DROP COLUMN owner_provider;
ALTER TABLE teams DROP COLUMN owner_sub;
