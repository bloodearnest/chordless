/**
 * What the app says to people, in English: a Fluent file (https://projectfluent.org/fluent/guide/)
 * held in a template literal, so that every tool, test and bundler loads it as the module it is.
 * Edit it by hand, or in the running app in dev with Alt + right click on a message. How to write
 * the messages, and how they are used: docs/COPY.md.
 *
 * Only Fluent is in the literal: it must have no backtick and no `${` in it (the editor says so).
 */
// biome-ignore lint/complexity/noUselessStringRaw: a message can come to have a backslash (Fluent's own escapes), which must reach Fluent as it is
export default String.raw`
## Actions: the buttons on a message

action-undo = Undo
action-confirm = Confirm
action-cancel = Cancel
action-try-again = Try again
action-reload = Reload
action-check-for-updates = Check for updates

## Setlists

toast-setlist-delete-failed = Couldn't delete the setlist.

# A setlist was deleted; the message offers Undo. { $title } is its name.
toast-setlist-deleted = Deleted { $title }.

# Moving a setlist to another space found one with the same name already there.
# { $title } is the setlist, { $space } the space it was to go to.
toast-setlist-move-exists = { $title } is already in { $space }, so it was left here.

toast-setlist-move-failed = Couldn't move the setlist.

# { $title } is the setlist, { $space } the space it went to.
toast-setlist-moved = Moved { $title } to { $space }.

# A setlist read from an email the person forwarded is waiting for them to check and make, seen for the
# first time on this device. { $name } is its name (the email's subject). The message offers Open.
toast-email-import-waiting = A setlist from your email is waiting: { $name }
# The same, for more than one at once. { $count } is how many.
toast-email-imports-waiting = { $count } setlists from your email are waiting
toast-email-import-open = Open

# A change to the setlist's name, date or notes could not be saved.
toast-setlist-details-failed = Couldn't save the setlist details. They are as they were.
toast-setlist-note-failed = Couldn't save the note. It is as it was.

# A setlist was changed by someone else (a sync brought their change in), and what changed was not
# anything that can be listed. { $title } is the setlist.
toast-setlist-updated = { $title } was updated

# The same, with what changed in { $changes } (a list: "added Amazing Grace, moved Holy").
toast-setlist-updated-with = { $title } was updated: { $changes }

toast-setlist-restore-failed = Couldn't bring the setlist back.

# A deleted setlist was brought back by Undo. { $title } is its name.
toast-setlist-restored = Brought back { $title }.

# Songs that were just imported.
toast-saved-add-failed = Couldn't add to the setlist.
toast-setlist-song-add-failed = Couldn't add the song to the setlist.
toast-setlist-version-changed = { $title }: this setlist now plays { $version }.
toast-setlist-version-failed = Couldn't change the version of the song.
toast-setlists-move-failed = Couldn't change the setlists.
toast-setlist-version-not-in-library = Other people couldn't open { $version }, as it isn't in the church's library yet. Try again once it is there.
toast-setlist-song-remove-failed = Couldn't remove the song from the setlist.
toast-setlist-song-move-failed = Couldn't move the song.
toast-setlist-song-key-failed = Couldn't change the key of the song.
# The new key, tempo or capo is shown, but was not kept. { $title } is the song.
toast-setlist-song-setting-failed = Couldn't save the change to { $title }.
toast-setlist-song-structure-failed = Couldn't change the structure of the song.

toast-setlist-create-failed = Couldn't create the setlist.

## Songs

toast-range-save-failed = Couldn't save the melody range.
# A song waiting to be imported could not be saved on this device. { $title } is the song.
toast-import-save-failed = Couldn't save { $title }.
# Some of the songs waiting to be imported could not be saved. Those that were are off the list.
toast-queue-save-failed = Couldn't save all the songs.
# { $title } is a song waiting to be imported, which could not be marked as the person's own arrangement.
toast-queue-own-failed = Couldn't change { $title }.
# A song waiting to be imported could not be taken off the list. { $title } is the song.
toast-queue-remove-failed = Couldn't remove { $title } from the list.
# A song's structure (the order its sections are sung in) could not be saved on this device.
toast-structure-save-failed = Couldn't save the structure.

toast-cue-save-failed = Couldn't save the cue. It is as it was.

# A cue was deleted; the message offers Undo.
toast-cue-deleted = Cue deleted
# The same two, for the note on a whole song.
toast-song-note-save-failed = Couldn't save the note. It is as it was.
toast-song-note-deleted = Note deleted

toast-version-report-failed = Couldn't change the CCLI number.
toast-version-rename-failed = Couldn't rename the version.
toast-version-merge-failed = Couldn't merge the songs.
toast-version-default-failed = Couldn't make it the default.
toast-version-delete-failed = Couldn't delete the version.
toast-song-delete-failed = Couldn't delete the song.

## People and teams

# What went wrong when changing a person in a team's list of people.
toast-people-rename-failed = Couldn't rename them.
toast-people-add-address-failed = Couldn't add the address.
toast-people-remove-address-failed = Couldn't remove the address.
toast-people-merge-failed = Couldn't merge them.
toast-people-delete-failed = Couldn't delete them.

# The person was found to be in a team this device did not have; it was added. { $name } is the team.
toast-teams-added-one = Added the team { $name }, which you are in.

# The same for several: { $count } of them, with their names in { $names }.
toast-teams-added-many = Added { $count } teams you are in: { $names }.

# A space's songs and setlists could not be fetched. { $space } is its name.
toast-space-fetch-failed = Couldn't get { $space }'s songs and setlists.

# Said after the sentence for what happened to the folder, in each of the messages below.

## The data on this device

toast-db-too-old = The data on this device is from an old version of Chordless.
toast-db-too-old-details = It is too old to be upgraded here, and has been left as it is. Your songs and setlists are on Chordless: sign in on another device to see them.

toast-db-too-new = This device has newer Chordless data than this version can read.

# { $version } is the number of the version of the data's format that this app reads.
toast-db-too-new-details = The data is newer than version { $version } of its format. Check for a newer version of the app.

toast-reload-held = This page needs the new version of Chordless.
toast-reload-held-details = Reloading gets it, but stops what is playing. Everything else you have open still works, so press Reload when you're ready.
toast-db-updated-elsewhere = Chordless was updated in another window. Reload this one to carry on.

# Another window of the app has the data open, and so the update here cannot finish.
toast-db-other-windows = Close the other Chordless windows to finish updating.

## Help (the page for each page of the app: Menu > Help)

### The setlists (the home page)

help-home-intro-1 = Every service has a setlist: its songs, in order, each in the key you will play it in. This page lists all of yours, the newest first.
help-home-finding-heading = Finding a setlist
help-home-finding-tap-label = Tap a setlist
help-home-finding-tap-text = Opens it, ready to play from. Its row shows who leads it, the kind of service and how many songs it has.
help-home-finding-months-label = Months
help-home-finding-months-text = What is coming up is at the top, then the past, a month at a time. Tap a month to open or close it. Scroll down, and earlier ones appear.
help-home-finding-teams-label = Teams
help-home-finding-teams-text = If you are in more than one team, or have setlists of your own too, their names are in a row at the top. Tap one to see only its setlists, and tap it again to see them all.
help-home-new-heading = A new setlist
help-home-new-create-label = Create
help-home-new-create-text = Choose the date (next Sunday is filled in for you) and who leads, then add the songs.
help-home-new-email-label = From an email
help-home-new-email-text = If your leader emails the songs, forward the email, and [Chordless makes the setlist from it](/import-setlist).
help-home-new-link-label = From a link
help-home-new-link-text = Someone sent you a link to a setlist? Tap it. If Chordless is installed and the link opens in your browser instead, copy the link and choose “Open setlist link” in the menu.
help-home-ready-heading = Before the service
help-home-ready-offline-label = No wifi? No problem
help-home-ready-offline-text = Setlists on this device open without a connection. [This device](/device) says whether it is ready, and whether it has the latest changes.
help-home-ready-menu-label = Menu
help-home-ready-menu-text = The song library, your [preferences](/preferences), importing songs and the rest of the app.

### Importing songs

help-import-intro-1 = Bring songs into your library from files, from text you paste, or straight from SongSelect. You need a connection, and to be signed in. Once a song is in your library, it works offline.
help-import-ways-heading = Ways to import
help-import-ways-files-label = Files
help-import-ways-files-text = Open “From SongSelect” or “Other ChordPro”, and choose one file or many at once. A song from SongSelect needs two: its ChordPro and its lead sheet PDF, in the same key. The lead sheet is where the sheet music, the order and the melody’s range come from.
help-import-ways-paste-label = Paste
help-import-ways-paste-text = Copy the ChordPro text of a song from anywhere, paste it into the box under “Other ChordPro” and press Add.
help-import-ways-songselect-label = SongSelect, in one click
help-import-ways-songselect-text = On a computer, the bookmarklet sends the song you are looking at on SongSelect to Chordless, lead sheet and all. Open “From SongSelect” to set it up. You need your own SongSelect sign-in.
help-import-ways-email-label = A whole setlist
help-import-ways-email-text = Forward a leader’s email, and [make a setlist from it](/import-setlist).
help-import-where-heading = Before it is in your library
help-import-where-library-label = Songs wait here first
help-import-where-library-text = What you add waits on this page until you save it, on any device you sign in on, for 30 days. It says what a song still needs.
help-import-where-setlist-label = Check it, then save it
help-import-where-setlist-text = Open a song to see how it looks and the order it is sung in, and change the order if it is wrong. Then save it to your library, and add it to a setlist if you like. With many songs, “Save them all” saves those that need no checking.
help-import-where-already-label = Already in your library?
help-import-where-already-text = If the words or chords are different, Chordless shows you how, and asks what to do. Your own song stays as it is until you choose.

### Importing a setlist from an email

help-import-setlist-intro-1 = When a leader emails the songs for a service, with their charts attached as PDFs, Chordless can make the setlist from it.
help-import-setlist-send-heading = Send the email
help-import-setlist-send-forward-label = Forward it
help-import-setlist-send-forward-text = Forward the leader’s email, with the PDFs still attached, to the address on this page. Send it from an address you sign in to Chordless with, or it can’t be matched to you.
help-import-setlist-send-reply-label = Wait for the reply
help-import-setlist-send-reply-text = Chordless answers with what it found. The setlist then waits here for a week, on every device you are signed in on, and the menu tells you about it.
help-import-setlist-check-heading = Check it, then create it
help-import-setlist-check-details-label = Date and leader
help-import-setlist-check-details-text = Chordless reads these from the email. Check them, and change what is wrong.
help-import-setlist-check-songs-label = Songs
help-import-setlist-check-songs-text = Each one is matched to a song in your library, in the key the email gives. Leave out any you don’t want.
help-import-setlist-check-missing-label = A song you don’t have
help-import-setlist-check-missing-text = The PDFs in the email are not imported. Get the song from SongSelect and [import it](/import-song), then come back here. Or leave it out, and add it later.
help-import-setlist-check-same-date-label = Already have a setlist for that day?
help-import-setlist-check-same-date-text = Choose whether to update it or make another. If you update it, you see what will change first.

### This device

help-device-intro-1 = This page answers one question: can you rely on Chordless on this device, even with no wifi?
help-device-before-heading = Before a service
help-device-before-open-label = Open Chordless with a connection
help-device-before-open-text = Do it on each device you will play from. It fetches the latest setlists by itself.
help-device-before-check-label = Look at the top of this page
help-device-before-check-text = “Ready to use offline” means you are set. Anything else says what is missing, and what to do about it.
help-device-rows-heading = If something is not ready
help-device-rows-sync-label = Sync
help-device-rows-sync-text = Changes you made with no connection are sent when you are next online. Until then, your team does not have them: keep Chordless open until this says “Synced”.
help-device-rows-install-label = Install
help-device-rows-install-text = Browsers can clear what a website has saved. An installed app is much safer from that, and fills the whole screen.
help-device-rows-version-label = Version
help-device-rows-version-text = Updates arrive by themselves. When one is ready, reload at a quiet moment, not in the middle of a song.
help-device-data-heading = Your songs and setlists
help-device-data-export-label = Export
help-device-data-export-text = Saves a library as a file, for a copy of your own. For a church’s library, you need to be one of its admins.
help-device-data-import-label = Import
help-device-data-import-text = Adds what a file has and the library does not. Nothing is deleted.
help-device-data-repair-label = Repair
help-device-data-repair-text = For a blank page, or one with no menu. It fetches the app again and leaves your songs and setlists alone.

### Account and Teams

help-account-intro-1 = Chordless works without an account, on this device alone. Sign in, and your songs and setlists are kept safe, are on all your devices, and you can join your church.
help-account-you-heading = Your account
help-account-you-signin-label = Signing in
help-account-you-signin-text = Use your email address, and Chordless sends you a link and a code. Or use a Google account. There is no password to remember.
help-account-you-name-label = Name
help-account-you-name-text = What the other people in your church see.
help-account-you-logout-label = Log out
help-account-you-logout-text = Only on this device. The songs and setlists already here stay.
help-account-libraries-heading = Your libraries
help-account-libraries-personal-label = Personal Space
help-account-libraries-personal-text = Your own songs and setlists. Nobody else sees them, unless you share one.
help-account-libraries-church-label = Churches
help-account-libraries-church-text = A church has one library of songs, and a set of teams, each with its own setlists. Manage opens the church’s page, with its people and teams.
help-account-libraries-default-label = Default
help-account-libraries-default-text = Where your new setlists and imported songs go, unless you choose somewhere else at the time. This choice is for this device only.
help-account-libraries-sync-label = Sync
help-account-libraries-sync-text = It happens by itself. Press the button if you are waiting for something and want it now.
help-account-joining-heading = Joining a church, or starting one
help-account-joining-invite-label = You have an invite
help-account-joining-invite-text = Open the link in it. If you use the installed app and the link opens in your browser, get the code there, then [enter the code](/join) in the app.
help-account-joining-create-label = Create a church
help-account-joining-create-text = You become its admin. Add its teams, then invite the people.

### A church

help-church-intro-1 = The teams of your church, the people in it and what each of them can do. Everyone has all of the church’s songs, and the setlists of the teams they are on.
help-church-roles-heading = Who can do what
help-church-roles-member-label = Team member
help-church-roles-member-text = Plays from the setlists. They can set a song up for themselves, such as a capo or what each section shows. It stays the same for everyone else.
help-church-roles-leader-label = Worship leader
help-church-roles-leader-text = Also makes and changes setlists, for the teams they are on, and adds songs to the library. Chordless asks before they change a setlist someone else leads.
help-church-roles-admin-label = Admin
help-church-roles-admin-text = On every team. Also corrects and deletes songs for everyone, and looks after the teams, the people and the church’s details.
help-church-admins-heading = For admins
help-church-admins-invite-label = Invite someone
help-church-admins-invite-text = Choose their role, and one team or more. Chordless emails them a link, and shows it to you to send another way. It works once, for a week.
help-church-admins-person-label = Edit a person
help-church-admins-person-text = Change their role or their teams, or remove them from the church.
help-church-admins-teams-label = Teams
help-church-admins-teams-text = Add a team, or edit one to change its name or its colour. Archive a team you no longer use: its setlists are kept, and you can bring it back.
help-church-more-heading = Everyone
help-church-more-activity-label = Activity
help-church-more-activity-text = What changed in the church’s library, and who changed it. Admins can have it as a daily email.
help-church-more-leave-label = Leave this church
help-church-more-leave-text = Its setlists and songs go from your devices. If you are its only admin, make someone else an admin first.
help-church-more-offline-label = No connection?
help-church-more-offline-text = The church’s teams and people can only be changed online. Its setlists and songs still open.

### A church's activity

help-activity-intro-1 = What changed in the church’s library, the newest first: songs added, edited, deleted and put back, and people joining and leaving. Changes to setlists are not here.
help-activity-using-heading = Using it
help-activity-using-filter-label = Find a change
help-activity-using-filter-text = Choose the kind of change, who made it, or one song.
help-activity-using-open-label = Tap a song
help-activity-using-open-text = Shows the song’s history: each change to it, and what was different.
help-activity-using-undo-label = Undo a mistake
help-activity-using-undo-text = An admin can restore an earlier chart from the song’s history. The one it replaces stays in the history too, so nothing is lost.

### The setlist overview

help-overview-title = Setlist Overview
help-overview-intro-1 = This is your setlist: the songs for the service, in the order you will play them, each with the key it will be played in.
help-overview-intro-2 = Tap a song to open its lyrics and chords. Once you are playing you will mostly stay on the songs, and come back here when you want to see the whole list.
help-overview-getting-around-heading = Getting around
help-overview-getting-around-tap-a-song-label = Tap a song
help-overview-getting-around-tap-a-song-text = Opens its lyrics and chords.
help-overview-getting-around-swipe-left-or-press-label = Swipe left (or press →)
help-overview-getting-around-swipe-left-or-press-text = Goes to the first song, and on through the setlist from there.
help-overview-getting-around-menu-label = Menu
help-overview-getting-around-menu-text = Jump straight to any song in the setlist, or go to your other setlists, the song library and your [preferences](/preferences).
help-overview-while-you-are-playing-heading = While you are playing
help-overview-while-you-are-playing-add-song-label = Add Song
help-overview-while-you-are-playing-add-song-text = A song that was not planned? Find it in your library and it goes on the end of the setlist. This is always available, even in the middle of a service.
help-overview-sharing-and-details-heading = Sharing and details
help-overview-sharing-and-details-share-label = Share or print
help-overview-sharing-and-details-share-text = Make a link that anyone can open to see this setlist, without needing to sign in. The button has a blue dot while the setlist is shared.
help-overview-sharing-and-details-print-label = Print or save as PDF
help-overview-sharing-and-details-print-text = Under Share or print. Print the songs, each on a page of its own, or save them all as one PDF. You choose which songs, and whether each has its lyrics, its chords, both, or its lead sheet.
help-overview-sharing-and-details-information-label = Information
help-overview-sharing-and-details-information-text = The setlist’s name, date and leader.
help-overview-changing-the-setlist-heading = Changing the setlist
help-overview-changing-the-setlist-intro = Moving, removing and re-keying songs are kept behind edit mode, so they cannot happen by accident while you are playing. Tap the pencil to turn it on, and again (or press Esc) to turn it off.
help-overview-changing-the-setlist-edit-label = Edit
help-overview-changing-the-setlist-edit-text = Turns edit mode on and off.
help-overview-changing-the-setlist-a-song-in-edit-mode-label = A song in edit mode
help-overview-changing-the-setlist-a-song-in-edit-mode-text = Each song gets a button to remove it, its key, and a handle to move it by. To change its tempo, open the song.
help-overview-changing-the-setlist-note-label = Note
help-overview-changing-the-setlist-note-text = Write a note above the songs for everyone who has the setlist: when to arrive, say, or what the service is about. It is shown when you are not editing too.
help-overview-changing-the-setlist-reorder-label = Reorder
help-overview-changing-the-setlist-reorder-text = Drag a song by its handle to move it up or down the setlist.
help-overview-changing-the-setlist-key-label = Key
help-overview-changing-the-setlist-key-text = Choose the key a song will be played in, for this setlist.
help-overview-changing-the-setlist-remove-label = Remove
help-overview-changing-the-setlist-remove-text = Take a song out of the setlist. It asks first, and the song stays in your library.

### A song in a setlist

help-song-title = Setlist Song
help-song-intro-1 = This is one song from your setlist: the lyrics, with the chords above them, in the key you will play it in.
help-song-intro-2 = When you finish it, swipe to the next. You can show or hide the chords on each section of the song, so the page shows just what you need.
help-song-getting-around-heading = Getting around
help-song-getting-around-swipe-left-or-right-or-press-label = Swipe left or right (or press → and ←)
help-song-getting-around-swipe-left-or-right-or-press-text = Goes to the next song, or the one before. Going back from the first song takes you to the overview.
help-song-getting-around-scroll-or-press-and-label = Scroll (or press ↑ and ↓)
help-song-getting-around-scroll-or-press-and-text = A long song carries on below the screen.
help-song-getting-around-menu-label = Menu
help-song-getting-around-menu-text = Jump straight to any song in the setlist, or go to the overview.
help-song-about-this-song-heading = About this song
help-song-about-this-song-key-capo-and-tempo-label = Key, capo and tempo
help-song-about-this-song-key-capo-and-tempo-text = What you are playing at the top of the page: the key, and the capo, tempo and time signature when the song has them.
help-song-about-this-song-information-label = Information
help-song-about-this-song-information-text = More about the song, such as who wrote it.
help-song-about-this-song-player-label = Player
help-song-about-this-song-player-text = Play a pad or a click track in the song’s key, to help the band start together. Stop it, or expand it for its settings, and to choose which of your pad sets plays for this song alone. The default for every song is in its settings. It can be turned off in its [settings](/media).
help-song-edit-mode-heading = Edit mode
help-song-edit-mode-intro = Changes to the song are kept behind edit mode, so they cannot happen by accident while you are playing. Turn it on, and the page gets controls for each section of the song, a bar of buttons under the header, and settings for the song. They are described next. Turn it off again to play.
help-song-edit-mode-edit-label = Edit
help-song-edit-mode-edit-text = Turns edit mode on and off. The Esc key turns it off too.
help-song-edit-mode-each-section-of-the-heading = Edit mode: each section of the song
help-song-edit-mode-each-section-of-the-intro = Every section of the song (a verse, the chorus, a bridge) gets its own controls, at the top of the section.
help-song-edit-mode-each-section-of-the-show-label = Show
help-song-edit-mode-each-section-of-the-show-text = Choose what that section shows: everything, just the lyrics, just the chords, or nothing at all.
help-song-edit-mode-each-section-of-the-collapse-label = Collapse
help-song-edit-mode-each-section-of-the-collapse-text = Fold the section up to a single line, and open it again.
help-song-edit-mode-the-bar-heading = Edit mode: the bar under the header
help-song-edit-mode-the-bar-intro = Buttons for the song as a whole. You see the ones that apply to you and to this song. On a larger screen each has its name, or what is chosen, beside its icon. In a team’s setlist, a button with an orange edge under it changes the song for everyone. The others change it just for you.
help-song-edit-mode-the-bar-show-label = Show
help-song-edit-mode-the-bar-show-text = Show the whole song as lyrics, chords, both, or its lead sheet if it has one. Sections with no words are folded up when you choose lyrics.
help-song-edit-mode-the-bar-note-label = Note
help-song-edit-mode-the-bar-note-text = For whoever leads the setlist: write a note on the whole song, for everyone, or change the one it has. It is described below.
help-song-edit-mode-the-bar-structure-label = Structure
help-song-edit-mode-the-bar-structure-text = For whoever leads the setlist: the order the song’s sections are sung in, in this setlist only. The song is shown in that order, and a section you leave out is hidden. Anyone can show it again for themselves in edit mode.
help-song-edit-mode-the-bar-version-label = Version
help-song-edit-mode-the-bar-version-text = When your library has more than one version of the song, choose which of them this setlist plays. If you can edit your library’s songs, it is also where you edit this one’s words and chords.
help-song-edit-mode-the-whole-song-capo-label = Capo
help-song-edit-mode-the-whole-song-capo-text = Choose where your capo goes, with the key the chords are played in at each fret. It is there once you have said you play guitar in [Preferences](/preferences), or turned on the capo there.
help-song-edit-mode-the-whole-song-instrument-label = Instrument
help-song-edit-mode-the-whole-song-instrument-text = Choose the pitch of your instrument (B♭, E♭ or F), and the chords are written for it. It is there once you have said you play one in [Preferences](/preferences).
help-song-edit-mode-the-whole-song-heading = Edit mode: key, tempo and capo
help-song-edit-mode-the-whole-song-intro = Each of these at the top of the page becomes a button. Tap one to change it. In a team’s setlist, the key and tempo have an orange edge, because they change for everyone. The capo and instrument are just yours.
help-song-edit-mode-the-whole-song-key-label = Key
help-song-edit-mode-the-whole-song-key-text = Choose the key to play in. The song’s own key is marked with a star, and there is a button to go back to it.
help-song-edit-mode-the-whole-song-tempo-bpm-label = Tempo (BPM)
help-song-edit-mode-the-whole-song-tempo-bpm-text = Slow the song down or speed it up, for the click track, or go back to the song’s own tempo.
help-song-edit-mode-the-whole-song-reset-label = Reset to Defaults
help-song-edit-mode-the-whole-song-reset-text = At the end of the song’s details (the Information button), in edit mode. It puts the song back as it was: its key, tempo, capo and which sections are shown. It asks first.
help-song-edit-mode-chords-heading = Edit mode: the song itself
help-song-edit-mode-chords-intro = Change a song’s words and chords in the library, if you are a worship leader, or the song is in your own space. In a setlist, press Version in the bar under the header. In the library it is Edit song there. It is in the song’s details too.
help-song-edit-mode-chords-tap-label = Tap a line
help-song-edit-mode-chords-tap-text = The whole song opens, and a tap on a line opens that. Type its words: a hyphen is where a word moves to the next note, so new words need as many syllables. Tap a chord to change it, in the key you are playing in. Verses that share a line of music on the lead sheet share their chords, so they change together. A song with no lead sheet is edited as text.
help-song-edit-mode-chords-save-label = Save
help-song-edit-mode-chords-save-text = It asks first what you are doing. Fixing a mistake puts it right in the song itself, in every setlist that has it, and you can go back to the original in the song’s details. Making a new version leaves the song as it is, and the setlist you are in can play yours. Press Next to look over what you changed before you save it.
help-song-edit-mode-cues-heading = Edit mode: cues and notes
help-song-edit-mode-cues-intro = Write a cue on the chart: how to play a part, where to drop out, when to come in. It is set in handwriting, at the end of its line, over a bar, or beside the name of a section. Cues are shown when you are not editing too. A cue belongs to this song in this setlist.
help-song-edit-mode-cues-tap-label = Press and hold a line, a bar or a name
help-song-edit-mode-cues-tap-text = Press and hold (or, on a computer, right-click) the words of a line, a bar where only the chords are shown, or the name of a section, to write a cue there. One on a line is over its bar for someone who sees only the chords, and the other way round.
help-song-edit-mode-cues-the-cue-label = The cue
help-song-edit-mode-cues-the-cue-text = Type the cue. “Seen by” is just you (the usual), or everyone: a cue for everyone goes with the setlist, so everyone who has it sees it. Only people who can edit the setlist can share a cue with everyone.
help-song-edit-mode-cues-change-or-delete-a-cue-label = Change or delete a cue
help-song-edit-mode-cues-change-or-delete-a-cue-text = Press and hold a cue to change it. Delete takes it off, and you can bring it back with Undo.
help-song-edit-mode-cues-a-note-for-the-whole-song-label = A note on the whole song
help-song-edit-mode-cues-a-note-for-the-whole-song-text = Whoever leads the setlist can use Note in the bar under the header. It is always for everyone. A song has only one: once it has one, Note opens it to change or delete, and so does pressing and holding it.

### The song library

help-library-title = Song Library
help-library-intro-1 = Every song you can put in a setlist lives here. Search for one, tap it to read it, and use edit mode to try it another way.
help-library-finding-a-song-heading = Finding a song
help-library-finding-a-song-search-label = Search
help-library-finding-a-song-search-text = Type part of a title, an artist or some of the lyrics. The search is kept in the address, so a link to it works too.
help-library-finding-a-song-tap-a-song-label = Tap a song
help-library-finding-a-song-tap-a-song-text = Opens it, to read its lyrics and chords, shown the way you have songs shown in [Preferences](/preferences). The order its sections are sung in is at the top right, if it is known: tap a section to go to it.
help-library-getting-around-heading = Getting around
help-library-getting-around-swipe-label = Swipe
help-library-getting-around-swipe-text = Swipe left from the list to the song, and right to come back to the list.
help-library-getting-around-scroll-label = Scroll
help-library-getting-around-scroll-text = Move through the list, or down a long song.
help-library-getting-around-menu-label = Menu
help-library-getting-around-menu-text = Your setlists, [preferences](/preferences), importing songs and the rest of the app.
help-library-getting-around-information-label = Information
help-library-getting-around-information-text = More about the song, such as who wrote it.
help-library-add-heading = Adding a song to a setlist
help-library-add-label = Add to Setlist
help-library-add-text = The plus at the top of an open song. Choose a setlist, or make a new one, and the song goes in at the end, in the key you have it in here. If you changed how any of its sections are shown, they are shown that way in the setlist too, just for you.
help-library-edit-mode-heading = Edit mode
help-library-edit-mode-intro = The pencil turns edit mode on, so you can try a song in another key, and choose how it is shown. Nothing you try here is saved: the song is as it was the next time you open it. It does go with the song when you add it to a setlist.
help-library-edit-mode-edit-label = Edit
help-library-edit-mode-edit-text = Turns edit mode on and off.
help-library-edit-mode-the-song-heading = Edit mode: the whole song
help-library-edit-mode-the-key-key-label = Key
help-library-edit-mode-the-key-key-text = The key at the top of the page becomes a button. Tap it to change the key the song is shown in, or to go back to the song’s own.
help-library-edit-mode-the-key-reset-label = Reset to Defaults
help-library-edit-mode-the-key-reset-text = At the end of the song’s details (the Information button), in edit mode. It puts the song back as it was: its key, and which sections are shown.
help-library-edit-mode-the-song-show-label = Show
help-library-edit-mode-the-song-show-text = Show the whole song as lyrics, chords, both, or its lead sheet if it has one. Sections with no words are folded up when you choose lyrics.
help-library-edit-mode-each-section-of-the-heading = Edit mode: each section of the song
help-library-edit-mode-each-section-of-the-intro = Every section of the song (a verse, the chorus, a bridge) gets its own controls.
help-library-edit-mode-each-section-of-the-show-label = Show
help-library-edit-mode-each-section-of-the-show-text = Choose what that section shows: everything, just the lyrics, just the chords, or nothing at all.
help-library-edit-mode-each-section-of-the-collapse-label = Collapse
help-library-edit-mode-each-section-of-the-collapse-text = Fold the section up to a single line, and open it again.

## Questions before something is changed
## (each has a heading, the message, and the label of the button that does it; Cancel is the other)

confirm-song-reset-heading = Reset Song?
confirm-song-reset-button = Reset

# In the library, which has no capo.

confirm-song-reset-message-setlist = This will reset the key, capo, and all section states back to defaults. This cannot be undone.

confirm-song-remove-heading = Remove Song from Setlist?
confirm-song-remove-button = Remove
# { $title } is the song.
confirm-song-remove-message = Are you sure you want to remove "{ $title }" from this setlist?

confirm-setlist-delete-heading = Delete Setlist?
confirm-setlist-delete-button = Delete

# For a setlist of a space that syncs. { $space } is the space it is in.
confirm-setlist-delete-shared = This deletes the setlist for everyone in { $space }.

# For one of a space that does not sync (yet).
confirm-setlist-delete-local = This deletes the setlist from this device.

confirm-setlist-move-heading = Move Setlist?
confirm-setlist-move-button = Move

# { $title } is the setlist, { $from } the space it is in and { $to } the one it is going to.
confirm-setlist-move-message = Moves { $title } from { $from } to { $to }. The charts it uses are copied, and its leader is added to { $to } if they are not there already. It is removed from { $from }.

confirm-logout-heading = Log out?
confirm-logout-button = Log Out
confirm-logout-message = This signs you out on this device only. Other devices stay signed in. Your songs and setlists stay on this device.

confirm-share-stop-heading = Stop guest access?
confirm-share-stop-button = Stop guest access
confirm-share-stop-message = Guests will lose access and their copy is removed the next time they open it. People with access through Chordless can still use the link.

space-reset-heading = Reset from Chordless
space-reset-text = Throw away this device's copy of the team and fetch it again from Chordless. For a device whose copy has gone wrong.
space-reset-button = Reset from Chordless
space-reset-confirm-heading = Reset this team from Chordless?
space-reset-confirm-button = Reset
space-reset-confirm-message = This device's copy of the team is deleted and fetched again. Anything changed here that has not synced yet is lost. It needs a connection, and can take a few minutes.
space-reset-failed = The team could not be reset. Nothing was changed if you were offline: try again when you are back online.

confirm-person-merge-heading = Merge?
confirm-person-merge-button = Merge
# { $person } is the one who goes, { $into } the one who stays.
confirm-person-merge-message = Merge { $person } into { $into }? The setlists { $person } leads are { $into }'s, and { $into } gains their email addresses. { $person } is no longer listed.

confirm-person-delete-heading = Delete?
confirm-person-delete-button = Delete
confirm-person-delete-message = Delete { $person }? They lead no setlists. They are removed from the Leader menu.

## What a page says while it loads, when it has nothing to show, and when it could not

status-loading = Loading…
status-checking = Checking…

## Joining a team with an invite link (src/components/team-join.ts)

## Inviting people

# Under an invite just made: whether Chordless emailed it. { $email } is who it is for.
invite-emailed = We have emailed the invite to { $email }. The link is here too, in case you want to send it another way.
invite-not-emailed = The invite could not be emailed, so send the link to { $email } yourself. It is shown once.

## A Team's list of people

# Something tried to add or change a person in a church's team on this device: a church's people are changed in its console, online.
people-church-online = A church's people are changed on Chordless, in the church's page, while online.
people-heading = Members ({ $count })
people-heading-personal = People who lead setlists ({ $count })
people-none-personal = Nobody leads a setlist here yet.
people-hint-personal = Edit changes a person's name and addresses. Two spellings of one person are put right by merging one into the other.
people-hint-read-personal = This library is view only, so the people cannot be changed.
person-name-heading = Name
person-name-aria = Name
person-emails-heading = Email addresses
# { $name } is a person's name.
person-emails-aria = Email addresses of { $name }
# { $address } is an email address.
person-email-remove-aria = Remove { $address }
# { $name } is a person's name.
person-email-add-aria = Add an email address to { $name }
person-email-add-placeholder = Add an email address
person-email-add = Add
person-merge-heading = Merge into another person
person-merge-hint = In case of duplicate identities, you can merge two together. This will merge their emails and any setlist they own into the same account
# { $name } is a person's name.
person-merge-aria = Merge { $name } into
person-merge-choose = Choose a person…
person-delete-heading = Delete
person-delete = Delete
person-delete-you = This is you.
person-delete-leads = They lead setlists, so they cannot be deleted. Merge them into someone instead.
people-search = Search people
people-none = Nobody matches.
people-column-name = Name
people-column-email = Email
people-column-actions = Actions
people-edit = Edit
people-edit-aria = Edit { $name }
people-you = you

## Signing in with an emailed code

# The other way to sign in, for someone with no Google account: Chordless emails a code to their address.
sign-in-or = or
sign-in-google = Continue with Google
sign-in-google-note = Signing in with Google only tells Chordless who you are: it does not read or change your files.
email-code-heading = Sign in
email-code-address-label = Email
email-code-send = Continue
email-code-sending = Sending…
email-code-sent = We have emailed { $email } a link and a 6-digit code. Open the link on this device, or enter the code here. It can take a minute, and it may be in your spam folder.
email-code-label = The 6-digit code
email-code-submit = Sign in
email-code-checking = Checking…
email-code-resend = Send it again
email-code-have = I already have a code
email-code-enter = Enter the 6-digit code for { $email }.
email-code-other-address = Use a different address
email-code-error-address = That does not look like an email address.
email-code-error-too-often = Too many tries. Wait a minute and try again.
email-code-error-send = The code could not be sent. Try again in a moment.
email-code-error-wrong = That code is not right. Check it and try again.
email-code-error-expired = That code has run out, or was used. Ask for a new one.
email-code-error-too-many = Too many wrong codes. Ask for a new one.
email-link-working = Signing you in…
email-link-choose = Where do you want to be signed in? If you use Chordless as an app from your Home Screen or Dock, it keeps its own sign-in, apart from this browser's, so use the code in the app instead.
email-link-here = Sign in in this browser
email-link-app = I use the installed app: show me the code
email-link-code-intro = Enter this code in Chordless to sign in as { $email }.
email-link-copied = The code is copied.
email-link-copy-by-hand = Copy the code by hand.
email-link-copy-button = Copy the code
email-link-code-steps = Open Chordless from your Home Screen or Dock, go back to where you were signing in, choose "I already have a code", and enter your address and this code. It works once, so do not also sign in in this browser.
email-link-failed = That link has been used or has run out. Ask for a new one.
email-link-none = To sign in, enter your email address and we will email you a link and a code.
email-code-error-failed = Signing in did not work. Try again in a moment.

status-setlists-loading = Loading setlists...
status-setlists-failed = Error loading setlists. Please check the console.
status-setlist-loading = Loading setlist...
status-setlist-info-loading = Loading setlist information...
status-setlist-info-none = No setlist information available.

status-songs-loading = Loading songs...
status-songs-failed = Error loading songs. Please check the console.
status-songs-none = No songs to display.
status-songs-no-match = No songs match your search.
# The library's list of songs with no lead sheet, when there are none.
status-songs-all-sheets = Every song here has a lead sheet.
status-song-load-failed = Couldn't load this song
status-song-info-loading = Loading song information...
status-song-info-none = No song data available.
status-song-card-none = No song data

# The library page, with nothing in it.
status-library-empty = No songs in library.
status-library-empty-detail = Import setlists to populate the song library.
# The same in the list of songs to add to a setlist.
status-library-empty-modal = No songs in library
status-library-empty-modal-detail = Import songs from the menu to fill the song library.

# A space (a Team, say) whose songs and setlists are coming from Chordless. { $space } is its name.
status-space-getting = Getting { $space }'s songs and setlists…
# What a screen reader says of the progress bar under it.
status-space-getting-label = Getting { $space }'s songs and setlists
status-space-not-fetched = { $space }'s songs and setlists have not been fetched yet.
status-space-not-fetched-detail = They come from Chordless. You need to be online and signed in.
status-space-no-setlists = { $space } has no setlists yet.
# A team with no setlists: what a team is for. { $space } is the team's name.
status-team-no-setlists-detail = A team's setlists are shared with everyone in { $space }, so the band has the songs, in the keys they will be played, on their own devices. Create the first, and the others will see it.
# The same, to someone who can read the team's setlists but not create them.
status-team-no-setlists-reader = A team's setlists are shared with everyone in { $space }. When a leader creates one, it will be here.
# The button on an empty space (a team, or the Personal space) that opens the form to create a setlist.
action-create-setlist = Create a setlist
action-get-them-now = Get them now
action-getting-them = Getting them…

## Signing in

account-signed-out-name = Not signed in
account-signed-out-text =
    Your songs and setlists stay on this device. Sign in to keep them safe with Chordless, on all your devices, and to see your church's setlists and songs.

## Lead sheets, and the pads that play under a song

# The button over a song that switches between its words and its lead sheet. The first is the label
# when the song has no lead sheet.
leadsheet-none = No lead sheet for this song

pad-error-load = Could not load pad sound for this key
pad-error-none = No pad set yet: upload one in Storage
# On the key of a song that changes key, in the player.
pad-none-key-change = No pads: this song changes key

## About

about-update-none-label = No updates here
about-update-none-detail = This browser isn't keeping the app's files, so every visit loads the latest.
about-repair-heading = Repair
about-repair-text = If Chordless shows a blank page, or a header with no menu, it can fetch its own files again. Your songs and setlists are not touched.
about-repair-link = Repair Chordless

## Who someone is in a Team (these are also in sentences: "as a worship leader")

role-owner = owner
role-admin = admin
# The role the Worker calls a writer, who may change the songs and setlists.
role-writer = worship leader
# The role the Worker calls a reader, who may only read.
role-reader = team member
role-owner-with-article = an owner
role-admin-with-article = an admin
role-writer-with-article = a worship leader
role-reader-with-article = a team member

## What a space is called (the page says Personal and Team, never "space")

space-kind-team = Team
space-kind-personal = Personal
space-role-view-only = View only
space-default = Default
# { $licence } is the CCLI licence number of the Team.
space-ccli = CCLI licence { $licence }

# What a space holds: { $songs } songs, { $setlists } setlists and { $size } (a size, "1.2 MB").
space-summary =
    { $songs ->
        [one] { $songs } song
       *[other] { $songs } songs
    } · { $setlists ->
        [one] { $setlists } setlist
       *[other] { $setlists } setlists
    } · about { $size }

# When a space last synced. { $when } is how long ago, or the date.
space-synced = Synced { $when }
space-not-synced = Not synced yet
space-sync-starting = Starting…
# During a long sync. $name is Personal or a team name. $done and $total count songs processed in this pass.
song-sync-progress = { $name } · Syncing songs ({ $done } of { $total })
chart-running = { $name } · Downloading charts ({ $done } of { $total })
chart-paused = { $name } · Chart downloads paused ({ $done } of { $total })
chart-queued = { $name } · More charts queued ({ $done } of { $total })
# { $reason } is what went wrong.
space-sync-failed = Sync failed: { $reason }
space-sync-sign-in = Sign in to sync
# A Personal space that was moved to Chordless as another account (docs/ACCOUNT.md)
space-library-lost = This Personal Space belongs to a different Chordless account than the one you are signed in as, so it cannot sync. Sign in as that account, or start a new Personal Space from the Account page.
space-library-lost-heading = This Personal Space belongs to another account
space-library-lost-message = The songs and setlists in { $name } on this device were synced with a different Chordless account than the one you are signed in as now, so they cannot be synced to this one. You can start a new, empty Personal Space: what is in { $name } on this device is removed, and nothing of it is sent to this account. Or leave it, and sign in as the account it belongs to.
space-library-lost-empty = Start an empty Personal Space
space-library-lost-later = Not now

# How long ago a sync was, for "Synced { $when }" and "Last synced: { $when }". { $count } is the number.
sync-time-now = Just now
sync-time-minutes =
    { $count ->
        [one] { $count } minute ago
       *[other] { $count } minutes ago
    }
sync-time-hours =
    { $count ->
        [one] { $count } hour ago
       *[other] { $count } hours ago
    }
sync-time-days =
    { $count ->
        [one] { $count } day ago
       *[other] { $count } days ago
    }

action-sync = Sync
action-manage-users = Manage Users
action-manage-data = Manage Data
# { $name } is the name of a space.
space-data-heading = { $name }: data
action-make-default = Make default

# A page for a space that is not on this device (an old link, say).
space-missing = This device has no such Personal Space or team. It may have been deleted.

space-export-heading = Export and import
space-export-text = Export the songs and setlists here as a zip file. This can be used as a backup, or imported into another device. On import, it will only add what is missing.
space-export-text-team = Export this Team's songs and setlists as a zip file, and import an export into it, on this device or another: it needs no Google account, and an import only adds what is missing.

## The Account and Teams page

account-heading = Chordless Account
church-card-setlists =
    { $count ->
        [one] { $count } setlist
       *[other] { $count } setlists
    }
church-card-songs =
    { $songs ->
        [one] { $songs } song in its library, about { $size }
       *[other] { $songs } songs in its library, about { $size }
    }
church-card-open = Manage
account-churches-your-heading = Your churches
account-churches-none = You are not in a church yet. To join one, open the invite link its admin sent you, or make your own.
account-churches-create = Create a church
account-personal-heading = Personal Space
account-personal-hint = Your own library, just for you: try out Chordless, or keep songs and setlists for events that are not your church's, such as a wedding, a small group or a concert.
# { $names } is the Teams that were put on this device, a list.
# <device> is a link to the This device page.
account-device-storage = What this device keeps, and how much room it takes, is on the <device>This device</device> page.

account-link-google = Connect Google account
account-logout = Log out
account-name-label = Name
account-name-none = Not set
account-name-add = Add your name
account-name-invalid = Enter a name of up to 100 characters.
account-name-save-failed = Saving your name failed: { $reason }
account-emails-label = Emails
account-emails-none = None yet
action-save = Save
name-prompt-heading = What should we call you?
name-prompt-text = This is the name your team sees, and the one on your own setlists. You can change it any time on the Account page.
name-prompt-later = Not now
action-edit = Edit

# What the card says after something was done. { $reason } is what went wrong.
account-signed-in = Signed in.
account-signin-failed = Signing in failed: { $reason }
account-logged-out = Logged out on this device.
account-logout-failed = Logging out failed: { $reason }

## Preferences

pref-behaviour-heading = Behaviour and options
pref-accessibility-heading = Appearance and accessibility

pref-play-heading = What do you play?
pref-lyrics-only = By default show only the lyrics
pref-show-capo = Show the capo and tuning controls
pref-show-pitch = Show the instrument pitch controls
pref-my-instrument = My instrument
pref-pitch-text = Each setlist and song can have its own, in edit mode.
pref-my-tuning = My guitar is tuned
pref-tuning-text = Each setlist can have its own, in edit mode.

# The choices of "What do you play?" (and the first-use setup): the choice and a line under it.
play-singer = I sing, or play drums
play-singer-description = Lyrics only at first, no key controls
play-guitarist = I play guitar
play-guitarist-description = Chords, lyrics, capo and tuning
play-transposing = I play a B♭, E♭ or F instrument
play-transposing-description = Chords, lyrics and instrument pitch
play-general = Another instrument
play-general-description = Chords and lyrics, as written
play-custom = Custom
play-custom-description = Choose each setting yourself

# The instrument pitches. The first word of each (B♭, E♭, F) is also what the header shows.
pitch-concert = Concert pitch
pitch-bb = B♭ (trumpet, clarinet, tenor sax)
pitch-eb = E♭ (alto or baritone sax)
pitch-f = F (horn)

tuning-standard = Standard (E)
tuning-eb = E♭ standard (-1)
tuning-d = D standard (-2)
tuning-db = D♭ standard (-3)
tuning-c = C standard (-4)
tuning-b = B standard (-5)

pref-chords-heading = Chords and lead sheets
pref-nashville = Nashville numbers
pref-nashville-text = Chords as numbers of the key: in G, 1 is G, 4 is C and 5 is D.
pref-nashville-minor = In a minor key, count numbers from
pref-nashville-minor-relative = Relative major (6m is the tonic)
pref-nashville-minor-tonic = Minor tonic (1m is the tonic)
pref-unicode = Unicode accidentals (♯/♭)
pref-plain-names = Plain note names
pref-plain-names-text = F, C, E and B, not E♯, B♯, F♭ and C♭, in chords and ranges. Lead sheets keep the scale's names.
pref-real-book = Real Book style lead sheets
pref-real-book-text = Handwritten notation, and its chord conventions (-7, ø7, °).
pref-moving-heading = Moving between songs
pref-scroll-top = Start each song at its top
pref-scroll-top-text = Off, you find it where you left it.
pref-window-text = How many songs each side are drawn before you swipe. More is smoother, but takes more memory.
pref-window-label = Songs ready ahead
pref-window-auto = Automatic
pref-window-small = Few (1)
pref-window-medium = Some (2)
pref-window-large = Many (3)
pref-structure-heading = Song structure
# Preferences: a list of a song's sections, in the order sung, in the corner of the song in a setlist.
pref-structure-viewer = Show the structure beside each song
pref-structure-viewer-text = The order its sections are sung in, at the top right. Tap one to go to it. For songs with a lead sheet, or a structure someone has set.
pref-screen-heading = Screen
pref-screen-text = While a setlist is open.
pref-keep-awake = Keep the screen awake
pref-battery-limit = On battery, let go after
pref-no-limit = No limit

# The last line of Preferences: which of them a person finds on their other devices.
pref-where-kept = When you are signed in, what you play, your chord and lead sheet settings and your chart colours are the same on all your devices. The rest are for this device only.

# A limit in words, in a sentence ("no touch for { $limit }"). { $count } is the number.
pref-limit-none = no limit
pref-limit-minutes =
    { $count ->
        [one] { $count } minute
       *[other] { $count } minutes
    }
pref-limit-hours =
    { $count ->
        [one] { $count } hour
       *[other] { $count } hours
    }

# What keeping the screen awake is doing: a word, and why.
wake-refused = Refused
wake-refused-detail = The device refused it. Battery Saver can cause this.
wake-unsupported = Unsupported
wake-unsupported-detail = This browser can't keep the screen awake.
wake-off = Off
wake-off-detail = The screen may turn off while you play.
wake-awake = Awake
wake-awake-detail = The screen is being kept awake.
# { $limit } is the time limit on battery ("15 minutes").
wake-awake-limit = The screen is being kept awake, until there is no touch for { $limit }.
wake-released = Let go
wake-released-detail = The device let go (another app, the screen off, or a low battery). It is taken again when you come back.
wake-expired = Timed out
wake-expired-detail = Let go after { $limit } with no touch, to spare the battery. Touch the screen to keep it awake again.
wake-ready = Ready
wake-ready-detail = The screen is kept awake while a setlist is open.
wake-power-mains = On mains power: there is no time limit.
wake-power-battery = On battery: the time limit applies.
wake-power-unknown = This device can't say if it is plugged in, so the limit always applies.
wake-ask-again = Ask again

## Whether a setlist's changes have got to everyone: a mark on it in the list, and in its header, which says this when it is pressed

setlist-sync-waiting = Not synced yet
setlist-sync-waiting-detail = Your changes are saved on this device. They go to your other devices and your team when there is a connection.
setlist-sync-refused = Not synced
# The reason the server gave is behind Details
setlist-sync-refused-detail = Your changes to this setlist are saved on this device, but Chordless could not accept them. Nobody else can see them.
setlist-sync-mine = Only on this device
setlist-sync-mine-detail = Your changes to this setlist are for you alone. Its leader, or an admin, can change it for everyone.

## This device (the version, updates, sync, offline use, install and storage)

# The Sync row: its status is "Synced { $when }" (space-synced), or one of these.
device-sync-heading = Sync
device-background-heading = Background sync
device-background-enabled = Enabled
device-background-off = Not enabled
device-background-available = Available
device-background-unknown = Can't tell
device-background-unknown-detail = Open Chordless with a connection to sync.
device-background-signed-out = Sign in to sync when Chordless is closed.
device-background-unsupported = This browser syncs only while Chordless is open.
device-background-uploads = This browser can send queued setlist edits.
device-background-queued = A background upload is scheduled.
device-background-no-uploads = Keep Chordless open to send edits.
device-background-refresh = Your browser chooses when to check for new setlists and charts.
device-background-no-refresh = Open Chordless to get new setlists and charts.
device-sync-detail = This device had the latest setlists then.
device-sync-stale-detail = There may be newer setlists. It syncs by itself when Chordless is open with a connection.
device-sync-never-detail = It syncs by itself when Chordless is open with a connection.
# { $count } is the number of setlist changes made here that the server does not have.
device-sync-waiting =
    { $count ->
        [one] { $count } setlist change to send
       *[other] { $count } setlist changes to send
    }
# { $count } is the number of setlists that were changed here and that the server did not accept.
device-sync-refused =
    { $count ->
        [one] { $count } setlist not synced
       *[other] { $count } setlists not synced
    }
device-sync-refused-detail = Chordless could not accept the changes made on this device. The setlists are marked in your list: open one to see why.
device-sync-waiting-detail = Keep Chordless open with a connection until they have gone.
device-sync-signed-out = Not signed in
device-sync-signed-out-detail = This device is not syncing. Sign in to get your latest setlists here, and to send your changes.
device-sync-unknown = Can't tell
device-sync-unknown-detail = This device's sync could not be read.

# The answer at the top of the page: whether Chordless can be relied on here, or what most stands in the way.
device-checking = Checking
device-checking-detail = Looking at how Chordless is on this device.
device-ready = Ready to use offline
device-ready-detail = The app, and the songs and setlists already on this device, open without a connection.
device-ready-update-detail = The app, and the songs and setlists already on this device, open without a connection. There is an update to load when you have a moment.
device-not-yet = Not ready offline yet
device-no-offline = Needs a connection
device-no-offline-detail = This browser can't save the app, so it opens only when you are online.
device-cleared = Some data here was cleared
device-cleared-detail = Check that your setlists are here before you rely on this device. Signing in brings back what was synced.
device-retired = Ready offline, but not syncing
device-retired-detail = What is on this device still opens. Update Chordless, below, to sync again.
device-waiting = Ready offline, with changes to send
device-waiting-detail = What is on this device opens without a connection, but your other devices and your team do not have your latest changes yet.
device-behind = Ready offline, but maybe not up to date
device-behind-detail = What is on this device opens without a connection, but there may be newer setlists. Open Chordless with a connection to get them.
device-unprotected = Ready offline, for now
device-unprotected-detail = The songs and setlists on this device open without a connection, but the browser may clear them. Installing Chordless, or asking the browser to keep them, helps.

about-app-heading = The app
about-technical-details = Technical details
about-client-contract = Local schema { $schema } · API v{ $api }
about-client-build = Build { $build }
about-version-unknown = Version unknown
# { $version } is the build's id.
about-version = Version { $version }
# { $date } is the day it was released ("12 October 2026").
about-version-released = Version { $version }, released { $date }
about-reload-now = Reload now

about-update-ready = Update ready
about-update-ready-detail = A new version is saved on this device. Reload to use it.
about-update-getting = Getting the update
about-update-getting-detail = A new version is being saved on this device.
about-update-checking = Checking
about-update-checking-detail = Looking for a new version.
update-takeover-failed = Couldn't switch to the update.
update-takeover-details = This version was still busy, so the new one couldn't take over. You can keep using this page. Try again reloads it, so press it when you're ready.
about-update-failed = Couldn't check
about-update-failed-detail = The server couldn't be reached. Are you offline? It tries again from time to time.
api-update-required = Update required to sync
api-update-required-detail = This version of Chordless can no longer sync. Your pending edits stay on this device. Update when you're ready to reload.
api-update-options = Update options
about-update-current = Up to date
# { $ago } is when ("just now", "5 minutes ago").
about-update-checked = Checked { $ago }.
about-update-current-detail = It checks when you open the app, and now and then while it is open.

# How long ago, in the middle of a sentence. { $count } is the number.
ago-now = just now
ago-minutes =
    { $count ->
        [one] { $count } minute ago
       *[other] { $count } minutes ago
    }
ago-hours =
    { $count ->
        [one] { $count } hour ago
       *[other] { $count } hours ago
    }

about-offline-heading = Offline
about-offline-none = Not offline
about-offline-none-detail = This browser can't save the app for offline use.
about-offline-ready = Ready offline
about-offline-ready-detail = The whole app is saved on this device, so it opens without a connection.
about-offline-not-yet = Not yet
about-offline-not-yet-detail = Reload the app once, so it can save itself for offline use.

about-install-heading = Install
about-install-button = Install Chordless
about-install-done = Installed
about-install-done-detail = Running as an installed app.
# In a browser tab, on a device that has the app installed.
about-install-elsewhere-detail = The app is on this device, and this is a browser tab. Open Chordless from your apps to use it full screen.
about-install-not = Not installed
about-install-not-detail = Install it to open full screen and keep its data safe.
# For an iPhone or iPad.
about-install-ios-detail = Tap the Share button, then Add to Home Screen. The installed app keeps its own data, so you will sign in again in it.
about-install-mac-detail = In the menu bar, choose File, then Add to Dock.
about-install-cannot = Can't install here
about-install-cannot-detail = This browser does not offer to install the app. If you have installed it already, open it from your apps.

about-storage-heading = Storage on this device
about-data-heading = Your data on this device
about-data-intro = Chordless keeps your songs and setlists for you as well: this is the copy on this device, for using it offline.
# { $size } is a size, "12.3 MB".
about-data-total = This device is using { $size } for Chordless in all.
about-data-total-unknown = This browser does not say how much it is using.
about-data-app-files = The app's own files
about-data-pads = Pads and media kept for offline use
about-data-databases = Songs, setlists and people, as the browser counts them
about-data-libraries = By library
about-data-personal = Personal
about-data-counting = Counting…
about-data-none = Nothing is kept here yet.
about-data-export = Export
# { $name } is the library the button is for (said by a screen reader).
about-data-export-named = Export { $name }
# { $file } is the name of the file the browser was given, { $size } its size.
about-data-exported = Exported to { $file } ({ $size }).
about-data-export-admin = Only an admin of the church exports its library.
about-data-export-failed = The export could not be made.
about-data-export-church-offline = You need to be online to export a church: its teams and its people are on the server.
about-data-export-church-admin = Only an admin of the church exports it.
about-data-export-church-note = The export holds the church's people, with their names and email addresses, as well as its songs, setlists and teams: keep the file as carefully as the list itself.
# { $name } is the library the button is for (said by a screen reader).
about-data-import-named = Import into { $name }
# { $name } is the library the import is into.
about-data-import-confirm = Add what is missing to { $name }? It adds only what the file has that this library lacks, and deletes nothing.
# { $team } is the name of the church's team whose setlists these are to be.
about-data-import-team = The setlists it adds go to { $team }, the church's default team.
about-data-import-team-else = A setlist goes to the team of its name here; one of a team the church does not have, or that is archived, goes to { $team }, the church's default team.
# { $count } is how many teams the file has.
about-data-import-teams-matched =
    { $count ->
        [one] The file holds the church's team, and each setlist says which team it was of.
       *[other] The file holds the church's { $count } teams, and each setlist says which team it was of.
    }
# { $teams } is a list of team names, such as "Youth and Kids".
about-data-import-teams-add = The church does not have { $teams }, so they will be added.
# { $teams } is a list of team names that were added.
about-data-imported-teams = Teams added: { $teams }.
about-data-import-failed = The import could not be made.
about-data-invite-heading = People in the file who are not in the church yet
about-data-invite-intro = Nothing is sent until you press Invite. Each is invited to the teams they were on, with the role they had.
about-data-invite-button = Invite
# { $email } is the address the invitation is for (said by a screen reader).
about-data-invite-named = Invite { $email }
about-data-invite-failed = The invitation could not be made.
about-data-people-unchecked = The church's people could not be checked just now, so none are listed. Invite them from the church's page.
about-data-import-church-offline = You need to be online to add the church's teams that the file has: they are on the server.
about-data-import-admin = Only an admin of the church imports into its library.
about-data-import-no-team = The church has no team on this device to put the setlists in.
about-data-estimate = The size of a library is about: it is worked out from the text of its charts and its setlists, because a browser does not say how much each library uses.
about-storage-protect = Ask the browser to keep it
about-storage-protected = Protected
about-storage-protected-detail = The browser will not clear this app's songs and setlists to make room.
about-storage-not-protected = Not protected
about-storage-not-protected-detail = The browser may clear this app's data if the device runs short of room. Installing the app helps.
# Added after either of the two above, with a space between. { $size } is what the app uses ("3.2 MB").
about-storage-using = Using { $size }.
about-storage-unknown = Unknown
about-storage-unknown-detail = This browser can't say whether it will keep this app's data.

about-launch-heading = Kept between launches
about-launch-kept = Kept
# { $count } is how many times the app has opened here, { $date } the day of the first ("3 March 2026"), { $ago } when it was last opened ("2 hours ago"; empty if not known).
about-launch-kept-detail = Opened { $count } times on this device, since { $date }. Last opened { $ago }.
about-launch-first = Nothing from an earlier launch
about-launch-first-detail = This is the first time the app has opened here, or this device cleared its data since the last time. If you have used Chordless here before, tell support: it is worth knowing.
about-launch-partial = Partly cleared
# { $cleared } is the stores that were empty, such as "localStorage".
about-launch-partial-detail = This device cleared { $cleared } since the last launch, and kept the rest.
about-launch-local = localStorage
about-launch-database = IndexedDB
about-launch-unknown = Can't tell
about-launch-unknown-detail = This browser would not let the app keep a note between launches.

## The menu

menu-label = Navigation menu
menu-update-ready = Update ready: reload
menu-overview = Overview
menu-setlists = Setlists
menu-library = Song Library
# { $title } is the name of the page the Help is for ("Setlist Overview").
menu-help = Help: { $title }
menu-preferences = Preferences
menu-account = Account and Teams
menu-media-player = Media Player
menu-import = Import Songs
# In the menu while setlists read from the person's emails wait to be made. { $count } is how many.
menu-email-imports =
    { $count ->
        [one] A setlist from your email
       *[other] { $count } setlists from your email
    }
menu-about = About
menu-device = This device

## Theme, text size, chart colours and fonts (Preferences > Appearance and accessibility)

colours-heading = Chart colours and fonts
colours-text-light = For the light theme. Some readers with dyslexia or visual stress find a highlight easier.
colours-text-dark = For the dark theme. Some readers with dyslexia or visual stress find a highlight easier.
colours-summary-label = Your chart colours
colours-customise = Change colours and fonts
# The same button as it is shown, beside the colours (the one above is its name, read out).
colours-change = Change
colours-dialog-heading = Chart colours and fonts
colours-editing-light = Colours for the light theme. Switch to dark to edit its colours. Fonts apply to both.
colours-editing-dark = Colours for the dark theme. Switch to light to edit its colours. Fonts apply to both.
colours-lyrics = Lyrics
colours-chords = Chords
colours-cues = Cues and notes
colours-colour = Colour
colours-highlight = Highlight
colours-font = Font
colours-chord-tint = Chord highlight
colours-cue-private = Your own cues
colours-cue-shared = Cues and notes for everyone
colours-cue-tint = Cue highlight
# { $part } is one of the parts above ("Lyrics").
colours-pick-label = { $part } colour
colours-reset-label = Back to the theme's colour for { $part }
# { $ratio } is the contrast against what is behind it ("2.1").
colours-hard-to-read = Hard to read: { $ratio }:1 against what is behind it (4.5:1 or more reads well). Your choice is kept.
colours-alike = These look like your own cues. They are still told apart by the underline and the bullet.
colours-sample-section = Verse 1
colours-sample-private = build slowly
colours-sample-shared = all in
colours-reset = Reset all
colours-done = Done
tint-none = None
# { $part } is a highlight ("Chord highlight").
tint-none-label = None for { $part }

font-heading = App font
font-text = For menus, buttons and settings.
# { $area } is the part: App, Lyrics or Chords.
font-picker-label = { $area } font
# { $name } is what the app uses there unless another is chosen: one of the three below, or for the
# lyrics the name of the app's font ("Serif").
font-default-named = { $name } (default)
# The fonts the app asks for (style.css): System UI is the device's own interface font.
font-default-ui = System UI
font-default-chords = Source Sans Pro
font-default-cues = Caveat
font-default-note = the app's own
font-clear = Clear sans
font-clear-note = wide, open letters (Verdana, Tahoma)
font-friendly = Friendly
font-friendly-note = rounded, easy to tell apart (Comic Sans)
font-humanist = Humanist sans
font-humanist-note = softer shapes (Calibri, Gill Sans)
font-serif = Serif
font-serif-note = with feet (Georgia)
font-mono = Monospace
font-mono-note = every letter the same width

theme-heading = Theme
theme-system = System
theme-system-label = Use system preference
theme-system-title = Follow your system's theme preference automatically
theme-light = Light
theme-light-label = Light theme
theme-dark = Dark
theme-dark-label = Dark theme
# { $current } is the theme the system has now ("light" or "dark").
theme-following = Following system preference (currently { $current })

scale-heading = Font size
scale-text = All text, lyrics included, on this device only.
scale-slider-label = Font scale slider
scale-small = Small 80%
scale-normal = Normal 100%
scale-large = Large 125%
scale-largest = Largest 150%

## The media player's settings

mps-player = Enable Media Player
mps-player-text = Master control for all media player features
mps-metronome = Enable Metronome
mps-metronome-text = Click track with tempo and time signature
# The lines that unfold the settings under the metronome and the pads, in a dialog on a short screen
mps-click-more = Click options
mps-pads-more = Pad options
mps-stereo = Stereo Split (L/R)
mps-stereo-text = Pads → Left, Click → Right
mps-downbeat = Emphasise downbeat
mps-downbeat-text = Off, every click sounds like an off-beat one
mps-double = Double the click for slow songs
mps-double-text = Two clicks per beat at or below this tempo, unless a song says otherwise
mps-double-below = At or below (BPM)
mps-pads = Enable Pads
mps-pads-text = Background pad audio playback
mps-pad-max = Maximum pad volume
mps-pad-max-text = How loud the pads are with their knob all the way up
mps-padset = Pad Sound Set
mps-padset-text = Select which pad audio library to use
mps-padset-none = Chordless has no pads of its own: choose "Upload a new pad set…" to add a set you own
mps-padset-choose = Choose a pad set
mps-padset-none-yet = No pad sets yet
mps-padset-upload = Upload a new pad set…
mps-padset-preparing = Preparing pad set…

## The first time (the questions on first use, the welcome card, and why to install)

first-use-heading = Welcome to Chordless
first-use-intro = Chordless is an application for managing and using setlists for bands. A few quick questions to set up some defaults for you:
first-use-later = You can change this later in Preferences, where each setting can be set by itself.
first-use-skip = Skip
first-use-continue = Continue

welcome-lead = Chordless shows the lyrics and chords of your worship songs, arranged into a setlist for each service. It works offline, so it is ready even when the wifi is not.

# The heading of an empty Personal space, to someone signed in (someone who is not is welcomed with first-use-heading).
welcome-personal-heading = Your Personal space
# What the Personal space is for, under the heading.
welcome-personal-text = Your Personal space is for your own songs and setlists: for practice, another band, or a church that does not use Chordless yet. Only you see them. Your church's setlists are in its teams.

welcome-create-heading = Make a setlist
welcome-create-text = Pick the date and the songs, and it is ready to play from.

welcome-samples-heading = Try it
welcome-samples-text = Add a sample setlist of four public-domain hymns, to see how it works.
welcome-samples-button = Add a sample setlist
# { $reason } is what went wrong.
welcome-sample-failed = Could not add the sample setlist: { $reason }

welcome-songs-heading = Add your own songs
welcome-songs-text = Import ChordPro files (from SongSelect, with their lead sheet PDFs too), or paste the text of a song. If your church has a CCLI licence, the SongSelect bookmarklet adds songs, with their lead sheets, straight from SongSelect.
welcome-songs-button = Import songs

welcome-safe-heading = Keep them safe
welcome-safe-text = Sign in to keep your songs and setlists safe with Chordless, on all your devices, and to join your church's teams.
welcome-safe-button = Sign in

welcome-install-heading = Install it
welcome-install-text = Browsers can clear the saved data of a website that has not been used for a while: Safari does after about a week. An installed app is kept, and opens full screen, so your songs are there when you need them.
# Added after the text above, with a space, where the installed app is not the browser (it keeps its own data).
welcome-install-separate-data = The installed app keeps its own data, separate from Safari's, so you will need to sign in again in it.
# <strong> is the name of a button.
welcome-install-ios = Tap the <strong>Share</strong> button in your browser, then choose <strong>Add to Home Screen</strong>.
welcome-install-mac = In the menu bar, choose <strong>File</strong>, then <strong>Add to Dock</strong>.

why-install-link = Why install?
why-install-heading = Why install Chordless?
# <strong> is the lead of each reason.
why-install-stay = <strong>Your songs stay put.</strong> A browser can clear the saved data of a website it thinks is unused (Safari does after about a week). An installed app is protected from that, so your songs and setlists are still there on the day.
why-install-screen = <strong>The whole screen for the song.</strong> No address bar or tabs getting in the way.
why-install-feel = <strong>Feels like any other app you use.</strong> It has its own icon, opens in its own window, and shows up in your app switcher.
why-install-ios = On an iPhone or iPad the installed app keeps its own data, separate from Safari's, so you sign in again in it.
why-install-not-needed = Chordless works offline, checks for updates and can keep the screen awake in a browser tab too. Installing isn't needed for those.

## Importing songs from SongSelect (the bookmarklet, and how to install it)

# <strong> is the question that starts it.
ss-touch-tip = <strong>On a phone or tablet?</strong> The bookmarklet works best on a computer. Instead, download the song's ChordPro file and its lead sheet PDF from SongSelect, then choose both with "Import ChordPro Files" above.
ss-lead = Import songs from SongSelect directly into your Chordless library with one click using this bookmarklet.
ss-install-heading = Install Bookmarklet
ss-drag = <strong>Drag this button to your bookmarks bar:</strong>
ss-alt-heading = Alternative Method
# The two forms of a sentence: one for a computer, one for a phone or tablet.
ss-alt-text-desktop = If dragging doesn't work, you can create the bookmark yourself:
ss-alt-text-touch = You can create the bookmark yourself:
ss-alt-step-1-desktop = Create a new bookmark (Ctrl+D or Cmd+D)
ss-alt-step-1-touch = Create a new bookmark of any page, then edit it
ss-alt-step-2 = Name it "🎵 Import to Chordless"
ss-alt-step-3 = Copy the code below and paste it as the URL
ss-desktop-heading = Desktop Installation
# <strong> is what to do and <code> a key to press.
ss-desktop-1 = <strong>Show your bookmarks bar:</strong> Press <code>Ctrl+Shift+B</code> (Windows) or <code>Cmd+Shift+B</code> (Mac)
ss-desktop-2 = <strong>Drag the purple button above</strong> to your bookmarks bar
ss-desktop-3 = Navigate to a song page on SongSelect
ss-desktop-4 = Click the bookmark
ss-mobile-heading = Mobile Installation
ss-mobile-1 = The easiest way on a phone or tablet is to download the song's ChordPro file and its lead sheet PDF from SongSelect, then choose both with "Import ChordPro Files" above.
ss-mobile-2 = To use the bookmarklet anyway, bookmark any page, then edit the bookmark and paste the code from the "Alternative Method" above as its URL. On Android, run it by typing the bookmark's name in the address bar and tapping it.
ss-mobile-3 = On iPhone and iPad, songs it imports in Safari don't reach Chordless installed on the home screen, which keeps its own separate storage.
ss-how-heading = How It Works
ss-how-1 = Navigate to a song on SongSelect
ss-how-2 = Click the bookmarklet
ss-how-3 = It opens Chordless's Import Songs page, and downloads the song's ChordPro file and lead sheet from SongSelect, in the song's original key, using your login
ss-how-4 = It sends the song to Chordless, which saves it to your library
ss-how-5 = Choose a setlist to add it to and the key to play it in (it starts with the one picked on SongSelect), or just keep it in the library

bookmarklet-name = 🎵 Import to Chordless
bookmarklet-drag = Drag me to your bookmarks bar
bookmarklet-code-label = Bookmarklet code
bookmarklet-copy = 📋 Copy Code
bookmarklet-copied = ✅ Copied. Paste it as the new bookmark's URL.
bookmarklet-copy-failed = Copying was blocked: the code is selected, copy it from there.

## Importing songs (the page for files, pasted text and the bookmarklet, and what it says of each song)

import-reading-leadsheet = Reading the lead sheet…
# What a song that came as shared text or pasted text is called, where a list of what was not imported names it.
import-name-shared = Shared text
import-name-pasted = Pasted text

# A chart from an email or a PDF that has no song in the library to go with. <strong> is the title it has.
import-unmatched = Not in your library: <strong>{ $title }</strong>
# The button that takes a song of the library in its place. { $title } is the song.
import-use = Use { $title }
import-find = Download it from SongSelect ↗
# A link to SongSelect itself, on the import page and where a song is added to a setlist: for a song Chordless does not have.
songselect-open = Open SongSelect ↗
# The same link once something is typed in the search there. { $title } is what was typed.
songselect-find-typed = Find “{ $title }” on SongSelect ↗
# A PDF chart somebody sent is of a song the library has. { $title } is the song.
chart-match-found = { $title } is in your library.

# { $sections } are the sections of the ChordPro chart that the lead sheet does not match.
import-line-sheet-differs = The lead sheet does not match the ChordPro chart in { $sections }.
import-line-sheet-matches = The lead sheet matches the ChordPro chart.
# The lead sheet differs from the song's chart, or the chart is somebody's own: both are versions to choose from.
import-sheet-default = The lead sheet is a version of its own, and the song's default.
import-sheet-not-default = The lead sheet is a version of its own. The song's default is still another version.
import-sheet-make-default = Make the lead sheet the default
import-not-on-server = The import is saved on this device, but not on the server yet. Nothing is lost.

import-range-lowest = Lowest note
import-range-highest = Highest note
import-range-note = In { $key }, as written: men sing it an octave down.
import-range-wrong = The lowest note is above the highest.

import-into = Import into
# { $space } is the name of a Team.
import-space-team = { $space } (Team)

import-files = Import ChordPro Files
# The page that adds a lead sheet to a song the library has, and the button that goes to it.
add-sheet-heading = Add lead sheet
# { $key } is the key of the song's ChordPro, which the lead sheet has to be in too.
add-sheet-how = Download the lead sheet PDF from SongSelect in { $key }, the key of this song’s ChordPro, then choose it here.
add-sheet-how-no-key = Download the lead sheet PDF from SongSelect, in the same key as this song’s ChordPro, then choose it here.
# It was not added. { $sheet } and { $chart } are keys. <link> opens Import Songs.
add-sheet-other-key = That lead sheet is in { $sheet }, and this song’s ChordPro is in { $chart }. They have to be in the same key, so nothing was changed.
add-sheet-other-key-either = Get the lead sheet in { $chart } and choose it here. Or, to have the song in { $sheet }, <link>import both files</link> in { $sheet }.
add-sheet-choose = Choose lead sheet PDF
# The PDF says it is of another song. { $found } is the title it has.
add-sheet-other-song = This PDF looks like it is for another song: { $found }.
add-sheet-anyway = Add it anyway
add-sheet-unreadable = No melody could be read from this PDF. Check that it is the lead sheet, not the chord chart.
# { $title } is the song.
add-sheet-done = ✅ Lead sheet added: { $title }
add-sheet-has = This song has a lead sheet.
add-sheet-nowhere = A lead sheet cannot be added to this song: its library is read only, or is only on this device.
add-sheet-no-song = This song is not on this device.
add-sheet-back = Songs with no lead sheet
add-sheet-open = Open the song
add-sheet-failed = Could not add the lead sheet: { $reason }

import-paste = Paste ChordPro
import-button = Import
import-email = Import a Setlist from an Email
import-email-text = Forward a leader's email to Chordless
# Import Songs with no connection: importing finds songs on SongSelect and keeps them on Chordless.
import-offline = You're offline. Importing songs needs a connection, to SongSelect and to Chordless: it's here again when you're back online.
# On that choice, when setlists from the person's emails are waiting. { $count } is how many.
import-email-waiting =
    { $count ->
        [one] 1 waiting to be made
       *[other] { $count } waiting to be made
    }
import-songselect = On a computer: import in one click, with a bookmarklet

# The songs waiting to be imported (docs/IMPORT_WIZARD.md): what has come from files, pasted text or SongSelect, and is not in a library yet.
queue-intro = These songs are not in your library yet. They wait here, on any device you sign in on, for 30 days.
queue-loading = Looking for songs waiting to be imported…
# { $reason } is what went wrong.
queue-load-failed = Could not read the songs waiting to be imported: { $reason }
queue-load-failed-plain = Could not read the songs waiting to be imported.
queue-signed-out = Sign in to import songs. They wait on Chordless until you save them.
queue-sign-in = Sign in
queue-adding = Reading the song…
# { $n } is the file being read, of { $total }.
queue-adding-many = Reading file { $n } of { $total }…
# Above a list of files, each with why it was not taken.
queue-refused = Not added:
queue-not-a-song = This is not a ChordPro chart or a PDF.
queue-add-failed-plain = It could not be sent to Chordless. Try again.
# What a song from the bookmarklet is called, where it has no title.
queue-from-songselect = The song from SongSelect
# The two groups of the list. { $count } is how many songs.
queue-needing = Need something first ({ $count })
queue-ready = Ready to import ({ $count })
# The files a song has, and a file with the key it is in.
queue-chart = ChordPro
queue-sheet = Lead sheet
queue-file-key = { $file } in { $key }
# What a song still needs.
queue-needs-chart = Needs its ChordPro
queue-needs-sheet = Needs its lead sheet
# { $chart } and { $sheet } are keys.
queue-needs-one-key = The ChordPro is in { $chart } and the lead sheet in { $sheet }. They have to be in the same key.
queue-add-chart = Add ChordPro
queue-add-sheet = Add lead sheet
queue-replace-file = Replace one
# For a chart with CCLI's wording in it that somebody arranged themselves: it then needs no lead sheet.
queue-own = It’s our own arrangement
# Said by a screen reader. { $action } is one of the three above, { $title } is the song.
queue-file-for = { $action }: { $title }
# The × beside a song. { $title } is the song (said by a screen reader).
queue-remove-named = Remove { $title }
# × was pressed: the button that does it, and the one that does not.
queue-remove-now = Remove it
queue-keep = Keep it
# Saves every ready song that has nothing to be asked of it, at once.
queue-save-all = Save them all
queue-save-all-help = Any that you should look at first stay here, and say why.
# { $n } is the song being saved, of { $total }.
queue-saving = Saving song { $n } of { $total }…
# None could be saved with the others.
queue-none-saved = No songs were saved: look at each of these first.
# Why a song was not saved with the others: open it to look at it.
# Its chart does not say which part is a verse, and which a chorus.
queue-look-sections = Its sections have no names
# A chord sheet's PDF from SongSelect, which would need its lead sheet if the library did not have the song.
queue-have = You already have this song
queue-look-known = You already have it, with another chart
# A chart read from a PDF, with lines the reader was not sure of.
queue-look-unsure = Some of its lines may have been misread
queue-look-differ = Its lead sheet and its ChordPro differ
# Its words may have been read wrong from the lead sheet.
queue-look-faults = Some of its words may be wrong
queue-look-order = Its order may be wrong
queue-add-heading = Add songs
queue-add-more = Add more songs
# The two ways to add songs: each a heading with a line under it, which opens.
queue-way-songselect = From SongSelect
queue-way-songselect-text = Its ChordPro and its lead sheet
queue-way-other = Other ChordPro or PDF
queue-way-other-text = Files, or text you paste
queue-files = Choose files
queue-files-text = Choose ChordPro files or PDF charts, as many as you like. A PDF has to have text in it: a scan or a photo can’t be read.
# The same, for songs from SongSelect.
queue-files-both = Choose both files
queue-files-songselect = Or choose the ChordPro and the lead sheet PDF of a song, in the same key. You can choose many songs at once.
# A question that opens its answer, where a song from SongSelect is asked for both of its files.
why-both = Why both?
why-both-text = The ChordPro has the words and chords. The lead sheet has the melody, and the order the song is sung in. With both, you can show either one, and Chordless can check them against each other. It’s easiest to get them together now, in the same key.
queue-paste-add = Add

# The steps of importing one of those songs: checking it, and saving it.
check-heading = Import a song
check-loading = Reading the song…
# { $reason } is what went wrong.
check-failed = Could not open this song: { $reason }
check-failed-plain = Could not open this song.
# A song opened from an old link or another tab, which lacks a file.
check-not-ready = This song still needs something before it can be imported.
check-to-list = All songs
# The way back, for a chart that came with an emailed setlist.
check-to-setlist = Back to setlist
check-back = Back
check-next = Next
# The answer to "Does this look right?" and "Is it sung in this order?"
check-right = Looks right
check-skip = Skip the checks
# The same, where there is nothing after them but to save it.
check-skip-save = Save without checking
# Said by a screen reader for the bar at the top.
check-step = Step { $n } of { $total }
# A chart that does not say where its verses and choruses are. { $title } is the song.
check-sections = Name the sections of { $title }
check-sections-help = This chart does not say which part is a verse and which is a chorus. Sections are needed to hide or fold a part, and to show the order.
# The label of the choice beside each part, for a screen reader. { $n } counts the parts from 1.
check-sections-part = Part { $n }
check-sections-choose = What is this?
# A part that is not a section of its own, but more of the one before it.
check-sections-same = More of the one above
# The library has the song, with another chart. { $title } is the song.
check-known = You already have { $title }
# The one in the library has another title, and was found by its words. { $title } is the title of the one being imported.
check-known-by-words = This one is called “{ $title }”. It was found by its words.
# For a chart that was read from a PDF, how it differs from the library's. { $n } is how many of its chords are others, and { $list } is them: "Am7 on covered".
check-pdf-same = Its chords are the same as yours.
check-pdf-differences =
    { $n ->
        [one] One chord is not the same as yours: { $list }.
       *[other] { $n } chords are not the same as yours: { $list }.
    }
# { $chord } is a chord, and { $word } is the word it is on.
check-pdf-place = { $chord } on “{ $word }”
# The same, where there are more than are listed: the last of the list.
check-pdf-more = { $n } more
# { $n } of { $total } lines of the PDF have other words than the library's chart.
check-pdf-words =
    { $n ->
        [one] One of its { $total } lines has words that yours does not.
       *[other] { $n } of its { $total } lines have words that yours does not.
    }
# What is chosen to begin with, and can be changed.
check-pdf-suggest-skip = We suggest using the one you have.
check-pdf-suggest-both = It looks like another arrangement, so we suggest keeping both.
check-pdf-use = Use the one you have
check-pdf-use-help = The PDF’s chart is not imported. Next, you can add your song to a setlist.
# Over some lines of a chart that was read from a PDF, each of which could be chords or words.
check-pdf-unsure = These lines were hard to read in the PDF. Check them against it:
check-known-both = Keep both
check-known-both-help = The new one is another version of the song.
check-known-mine = Default: the one you have
check-known-new = Default: the new one
# What to call the one that is not the default: the new one, or the one in the library. The example is the name it has if none is given.
check-known-name-new = Name for the new version
check-known-name-mine = Name for the one you have
check-known-name-example = Alternate chords
# The two have different CCLI numbers (a hymn, by other people). { $mine } and { $new } are the numbers.
check-known-other-number = It has another CCLI number: yours is { $mine }, and this is { $new }. Kept both, each has its own.
# A chart with no CCLI number of its own, of a song that has more than one: a question over a list of them.
check-known-report = Report it as
check-known-replace = Replace yours
check-known-replace-help = Setlists that use it get the new chart, and keep their keys.
# Only for one with another CCLI number: two songs can have one title.
check-known-separate = It's a different song
check-known-separate-help = Only the title is the same. It is saved as a song of its own.
# The same, for one that was found by its words.
check-known-separate-words = They only share some words. It is saved as a song of its own.
check-discard = Remove from the list
# How the song looks. { $title } is the song.
check-song = Does { $title } look right?
# The library has the song already, and there is nothing to ask: what saving this one does.
check-have-adds-sheet = You already have this song, without its lead sheet. Saving adds the lead sheet to it.
check-have-updates = You already have this song. Saving brings it up to date.
# After either of those, where the two charts are in different keys. { $from } and { $to } are keys.
check-have-other-key = Its chart goes from { $from } to { $to }. Setlists keep their keys.
# { $sections } is a list of sections: "Verse 3 and Bridge".
check-differ = The lead sheet and the ChordPro differ in { $sections }.
# The lead sheet's words may have been read wrong: under it is a line for each of the four below.
check-faults = Some words may have been misread from the lead sheet. Check these against the ChordPro:
# { $section } is a section, "Verse 2", and { $words } a word or a few, which the ChordPro has there.
check-fault-start = { $section } may be missing its first words: “{ $words }”
check-fault-end = { $section } may be missing its last words: “{ $words }”
# { $words } is a part of a word, "ing".
check-fault-part = { $section } has “{ $words }”, which may be part of a word
check-fault-bracket = { $section } has a bracket on its own
# The same, as a short note beside the section where the song is shown.
check-fault-here-start = Check the start
check-fault-here-end = Check the end
check-fault-here-part = Check “{ $words }”
check-fault-here-bracket = Check the brackets
check-default = Which should be the default?
check-default-help = Both are kept, as versions.
check-tabs = Ways to see the song
check-tab-sheet = Lead sheet
check-tab-music = Sheet music
check-tab-chart = ChordPro
check-structure = Is it sung in this order?
check-structure-help = This list is shown beside the song in a setlist.
# The order was worked out from a ChordPro, which does not say it.
check-structure-guess = This is worked out from the chart, and is usually close. Check whether a section is missing, such as a last chorus. It is then shown beside the song in a setlist.
check-structure-change = Change the order
check-structure-edit = The order it is sung in
# { $title } is the song.
check-save-heading = Save { $title }
# { $key } is a key.
check-save-key = Its original key is { $key }.
# The same, for a SongSelect song, whose files can be in a key somebody picked. { $key } is a key.
check-save-key-songselect = It is saved in { $key }, as its original key. If that is not its original key, get both files again in the one it has.
# A chart that does not name its key: a question over a list of keys, and the list's first line.
check-no-key = This chart does not say what key it is in. Which is it?
check-no-key-choose = Choose a key
check-same = { $title } is already in your library
check-same-help = It is the same as yours, so nothing changes.
check-save = Save
# The button of the form for a new setlist, which songs are added to. Short, so that it fits beside Cancel on a phone.
check-create = Create
# In place of "Save", while it is being saved.
check-saving = Saving…

# Songs were just imported, and this asks whether to add them to a setlist. { $title } is the song, { $count } how many there are.
saved-one = { $title } is in your library.
saved-many = { $count } songs are in your library.
saved-ask-one = Do you want to add it to a setlist?
saved-ask-many = Do you want to add them to a setlist?
# Before a list of the setlists, whose last line is the next one here.
saved-setlist = Setlist
saved-new = A new setlist
# Under a song that the chosen setlist has.
saved-already = Already in this setlist
# The button that adds them to none.
saved-not-now = Not now

# Before a song is added to a setlist that has it already. { $title } is the song, { $place } its number in the setlist (from 1), { $key } the key it is in there ("A").
song-twice-heading = Already in this setlist
song-twice-message = { $title } is in this setlist already: song { $place }.
song-twice-message-key = { $title } is in this setlist already: song { $place }, in { $key }.
# The buttons: open the setlist at the song that is there, or add a second one all the same.
song-twice-go = Go to it
song-twice-add = Add it again

# A song from a bookmark made before the original key was always asked for. <link> opens the page that has the new bookmark.
import-old-bookmark = Your SongSelect bookmark is an old one, so this song is in the key picked on SongSelect, which may not be its original key. <link>Set the bookmark up again</link>, then import the song again to put it right.
import-add-to-setlist = Add to Setlist
import-add = Add

# "Add to Setlist" on a song that is open in the library. The list of setlists has these two headings.
add-setlist-coming = Coming up
add-setlist-earlier = Earlier
# There is no setlist to add to, and the person may not make one.
add-setlist-none = There are no setlists to add it to.
# What goes in the setlist: { $title } is the song, { $key } the key it was tried in ("A"). The second follows the first, where sections were folded or hidden.
add-setlist-key = { $title } goes in at the end, in { $key }.
add-setlist-sections = The sections you changed stay as you have them, just for you.
# { $title } is the setlist ("Sun 3 Jan - Youth").
add-setlist-added = Added to { $title }
add-setlist-added-me = Added to { $title }, just for you
add-setlist-open = Open
setlist-create-heading = Create New Setlist

## What to do with a song the library has (the choices when a song coming in is already there)

# How the chart coming in compares with the one the library has.
import-verdict-same-chart = The same words and chords, with other details.
import-verdict-different-chords = The same words, with different chords.
import-verdict-different-words = Different words: another version or arrangement.

# The headings over the two charts when they are compared.
import-chart-library = In your library
import-chart-importing = Importing

import-pick-legend = What to do with it
import-pick-skip = Do not import
import-pick-skip-help = Keep your current song as it is.

# Where a song, or one version of it, came from, beside it. { $user } is who imported or made it, { $date } the day.
origin-added-by-on = Added by { $user } on { $date }
origin-added-by = Added by { $user }
origin-added-on = Added on { $date }
# Songs from before the library kept a history, and songs downloaded from it
origin-unknown = Not recorded who added it

# What kind a version of a song is, beside its name: made from a lead sheet (with bars and notation), or a ChordPro chart alone.
version-kind-lead-sheet = Lead sheet
version-kind-chordpro = ChordPro
# Two versions with one name. { $name } is the name, and { $kind } is one of the two above.
version-with-kind = { $name } ({ $kind })
# A version in a sentence, as { $version } of other messages: by its name, or as the song's default where it has none.
version-said = “{ $name }”
version-said-default = the default
# What a version is called, to begin with, that is told apart by who arranged it, or by its CCLI number.
version-arranged-by = Arr. { $name }
version-ccli = CCLI { $number }

## Importing a setlist from an email (the page the reply Chordless sends links to, where the setlist waits)

email-import-heading = Import a setlist from an email
# <mail> is the address to forward to, as a link. { $address } is that address.
email-import-text =
    Forward the email a worship leader sent, with the songs attached as PDFs, to <mail>{ $address }</mail>. Chordless will read the email and PDFs, attempt to determine the songs.

    It will reply to say what it found, and the setlist waits here for you to check and import, on any device you are signed in to with the address you forwarded it from.
email-import-privacy = The email and its PDFs are not kept. Chordless reads the songs from them, and keeps the titles, keys, date and leader, the words and chords of the charts, and what the leader wrote beside the songs, for a week or until you make the setlist. No chart goes in your library unless you import it.
# Asked first when the page opens in a browser on an iPhone, an iPad, or Safari on a Mac, where an app installed from the Home Screen or Dock keeps its own data apart from the browser's.
email-import-choose = If you use Chordless as an app from your Home Screen or Dock, open the app and go to Import a Setlist: the setlist is waiting for you there. The app keeps its own sign-in and setlists, apart from this browser's.
email-import-here = Carry on in this browser
email-import-waiting = Waiting for you
# A setlist waiting: { $name } is its name, { $received } the day the email came, { $count } its number of songs.
email-import-waiting-item =
    { $name } · received { $received } · { $count ->
        [one] 1 song
       *[other] { $count } songs
    }
# { $email } is the address of the person signed in.
email-import-none-waiting = No setlist from an email is waiting for { $email }.
email-import-signed-out = Sign in with the address you forward emails from, and the setlists Chordless read from them are waiting here.
email-import-gone = That setlist is not waiting any more: it was made, dismissed, or a week has passed.
email-import-dismiss = Dismiss
email-import-list-failed = Could not look for setlists from email: { $reason }
email-import-reading = Reading the email…
# { $reason } is what went wrong.
email-import-create-failed = Could not create the setlist: { $reason }

# The heading of the review, for an email with no subject.
email-import-untitled = Setlist from an email
# Undoes every choice made on the review (keys, notes, songs left out, which song each is), back to what the email said.
email-import-reset = Reset to the email
# { $warning } is why the date is doubtful ("Sunday 12 October is a Saturday", from the email).
email-import-date-warning = { $warning }. Check the date below.
email-import-no-date = The email gave no date: check the one below (the nearest Sunday).
email-import-setlist = Setlist
email-import-songs = Songs
email-import-songs-hint = A song’s note is shown on the song, for everyone who has the setlist.
# What the leader's email says beside its songs, for the setlist's note; and, when a setlist is updated, whether it takes it.
email-import-setlist-note = Note on the setlist
email-import-setlist-note-hint = What the email says beside the songs. Everyone who has the setlist will see it, and so will anyone with its share link: take out what is not for them.
email-import-give-note = Add this note to the setlist
email-import-replace-note = Put this in place of the setlist’s own note: “{ $note }”
email-import-no-list = The email had no list of songs, so they are in the order the charts were attached. Check the order.

# Songs the email has that the library does not. <bookmarklet> is a link to the SongSelect bookmarklet. { $count } is how many.
email-import-missing-one = 1 song is not in your library yet. Open it on SongSelect and import it with the <bookmarklet>SongSelect bookmarklet</bookmarklet> (when asked where to put it, keep it in the library), then come back here: this page looks again when you return. Or import its chart from the email, if it has one, or leave it out.
email-import-missing-many = { $count } songs are not in your library yet. Open each on SongSelect and import it with the <bookmarklet>SongSelect bookmarklet</bookmarklet> (when asked where to put it, keep it in the library), then come back here: this page looks again when you return. Or import a song’s chart from the email, if it has one, or leave the song out.

email-import-saving = Saving…
email-import-update = Update setlist
email-import-create = Create setlist

# Who leads. { $label } is the leader as the email names them, <strong> the person it matched.
email-import-who-leads = Who leads
email-import-leader-match = The email's leader, “{ $label }”, is <strong>{ $person }</strong> by name.
email-import-leader-suggest = The email's leader, “{ $label }”, might be one of your people. Who is it?
email-import-leader-new = The email's leader, “{ $label }”, is not one of your people yet.
# Added after one of the three above, with a space. { $email } is the address in the email.
email-import-learns = { $email } is added to them, so the next email from it is matched by its address.
email-import-new-person = A new person: { $label }
# For a church's team, whose leaders are its worship leaders: the email's leader is not one of them (or not known).
email-import-leader-not-member = The email's leader, “{ $label }”, is not one of this church's worship leaders. The setlist can name them, or be led by one who is.
# The choice of leading by name only, for a church's team. { $label } is the email's leader.
email-import-name-only = Just the name: { $label }

# When the library already has a setlist for the date. { $date } is the date.
email-import-same-date-label = A setlist for this date
email-import-same-date-one = You already have a setlist for { $date }
email-import-same-date-many = You already have setlists for { $date }
# <setlist> is a link to the setlist. { $setlist } is its name.
email-import-update-target = Update <setlist>{ $setlist }</setlist>
email-import-new-setlist = Make a new setlist

# What updating would change.
email-import-a-song = A song
email-import-changes-label = Changes to the setlist
# { $setlist } is the name of the setlist.
email-import-changes = Changes to { $setlist }
email-import-changes-unnamed = Changes to the setlist
email-import-adds = Adds { $title }
email-import-keep = Keep { $title }, which the email does not have (it is removed otherwise)
# { $from } and { $to } are the old and the new key.
email-import-key-change = { $title }: key { $from } → { $to }
email-import-no-key = none
email-import-reordered = The songs are in the email’s order
email-import-nothing = The email has the same songs, in the same order and keys: nothing changes.
email-import-left-as-is = Its date, name, time and leader are left as they are.

# One song of the email.
email-import-include = Include { $title }
email-import-listed-as = listed as “{ $listed }”
email-import-paired = The email attached “{ $title }” in the same key, and no other song was left: taken to be this one.
email-import-key = Key
email-import-note = Note
email-import-in-library = ✓ In your library
# { $space } is the space the song is in, if not this one.
email-import-in-space = ✓ In “{ $space }”: it is copied into your library when you create the setlist
email-import-by-lyrics = No song has that title, but its words are in these:
email-import-is-it = Is it one of these?
email-import-which = Which song is { $title }
email-import-none-of-these = None of these
email-import-not-in-library = Not in your library.
email-import-open = Open it on SongSelect ↗
email-import-search = Search SongSelect for it ↗
email-import-leave-out = Leave it out
# The chart the email had for a song, as a PDF, beside the library's own.
email-import-chart-same = The emailed chart is the same.
# { $said } is one or more sentences: "2 chords are not the same as yours: Am7 on “covered”, and G on “sky”."
email-import-chart-differs = The emailed chart: { $said }
email-import-chart-another = It looks like another arrangement.
email-import-chart-version = Import it as a new version
email-import-chart-import = Import the emailed chart
# The same two buttons for a screen reader. { $action } is what the button says.
email-import-chart-of = { $action }: { $title }
# The label of a list of the song's versions, where the library has more than one.
email-import-version = Version
toast-email-chart-failed = Could not import the emailed chart of { $title }.

email-import-unlisted = Charts attached but not in the list
email-import-unlisted-label = Songs attached but not listed
email-import-add = Add { $title }

## The header, the pickers for key, capo, instrument and tuning, and a song's settings

menu-label-update = Navigation menu, update ready
menu-label-waiting = Navigation menu, a setlist from email is waiting
header-edit-toggle = Toggle edit mode
header-info = Information

selector-key = Key
selector-capo = Capo
selector-instrument = Instrument
selector-tuning = Tuning
selector-tempo = Tempo (BPM)
# Over the choices, where another is in use: { $value } is the song's own key or tempo.
selector-back-to = Back to { $value }
selector-options = Options
# What a setlist's or song's own choice follows when it makes none: "Same as { $follows }".
selector-follows-device = my device
selector-same-as = Same as { $follows }
selector-same-as-device = Same as my device
capo-open = Open
# { $count } is how many frets down the capo takes the chords when the key is not known.
capo-down = Down { $count }

# What a song is played in, in the header: its key, tempo and time, and how the person plays it.
# For a screen reader: all of it.
metadata-label = Song information
metadata-bpm = BPM
metadata-time = Time

# How a key fits the melody's range, said by a screen reader and in the badge's tip ("too high, low").
range-in-range = in range
range-high = high
range-low = low
range-too-high = too high
range-too-low = too low

settings-bpm-down = Decrease BPM
settings-bpm-up = Increase BPM
settings-display-lyrics = Lyrics
settings-display-chords = Chords
settings-display-sheet = Lead sheet
settings-reset = Reset to Defaults
# Beside that button, in the song's details: what it does, in a setlist, and in the library.
song-reset-text = Put this song’s key, tempo and capo back as they were, and which of its sections are shown.
song-reset-library-text = Put this song’s key back as it was, and which of its sections are shown.

## The media player

player-settings-heading = Media Player Settings
player-status-download = DOWNLOAD
player-status-playing = PLAYING
player-status-stopped = STOPPED
player-next = Next
player-key = Key
player-bpm = BPM
player-time = Time
player-on = On
player-off = Off
player-start = Start song
player-start-space = Start song (Space)
player-stop = Stop
player-expand = Expand player
# On the key that makes the downbeat (the 1st beat of the bar) louder: a few letters at most
player-downbeat = 1st
player-double-click = Double-speed click for this song
player-settings = Settings
player-collapse = Collapse player
player-knob-click = Click
player-knob-pads = Pads
player-volume-pad = Pad Volume
player-volume-click = Click Volume
player-toggle-click = Toggle click on/off
player-toggle-pads = Toggle pads on/off
# The list of pad sets to choose from for the song in view, and the button that opens it ({ $value } is what is chosen).
player-song-pads = Pads for this song
player-song-pads-label = Pads for this song: { $value }
player-song-pads-label-default = Pads for this song: { $value } (the default)
# In small letters on the button, over the name of the pad set: whose choice it is. There is room for about 13 letters.
player-song-pads-own = Song’s pads
player-song-pads-by-default = Default pads
# In the list, beside the set a song plays with where none is chosen for it: the one chosen for every song, in the player's settings.
player-song-pads-default = default
# In the list, where no set has been chosen for every song.
player-song-pads-no-set = None
# In place of the button, for a song that changes key: a pad is in one key.
player-song-pads-none = No pads
player-song-pads-key-change = It changes key
# The last of the list: it opens the player's settings.
player-song-pads-change-default = Change the default…
# A pad set this person chose that is no longer on the device.
player-song-pads-missing = Not on this device

## A setlist's details (the form, and what the dialog says of a setlist)

action-remove = Remove
songs-count =
    { $count ->
        [one] { $count } song
       *[other] { $count } songs
    }

details-date = Date
details-time = Time
details-type = Type
details-name = Name (optional)
details-name-example = e.g. Youth Service, Christmas Special
details-leader = Leader (optional)
details-no-leader = No leader
# { $name } is the person who is using the app.
details-leader-you = { $name } (you)
details-leader-named = { $name } (name only)
details-leader-other = Other…
details-leader-name = Leader's name
details-who = Which of these is you?
details-who-unsure = Not sure yet
details-who-new = None of these: add me

setlist-info-heading = Setlist info
# { $title } is the setlist's name and date.
setlist-info-edit = Edit: { $title }
setlist-info-edit-label = Edit setlist details
setlist-info-wrong-space = Added to the wrong place?
setlist-info-move = Move to this place
setlist-info-delete = Delete setlist
# { $space } is the Team the setlist is in.
# { $leader } is the person who leads it.
setlist-only-leader = Only { $leader }, a worship leader on the team or an admin can change this setlist.
setlist-only-its-leader = Only its leader, a worship leader on the team or an admin can change this setlist.

# Asked of someone who may change a setlist that another person leads, before they do. { $leader } is that person.
edit-scope-heading = This is { $leader }’s setlist
edit-scope-heading-unknown = This is someone else’s setlist
edit-scope-text = Do this for everyone, or only for yourself? Nobody else sees what you change for yourself.
# The same, for what has no personal form: the order of the songs, a song's key, tempo, structure and version, taking one out, and the setlist's details.
edit-scope-text-shared = What you change here, you change for everyone.
edit-scope-everyone = Change it for everyone
edit-scope-me = Just for me

# The leader's note on a whole setlist, above its songs: the buttons in edit mode, and the dialog that writes it.
setlist-note-add = Add a note
setlist-note-change = Change the note
setlist-note-heading = Note on this setlist
setlist-note-example = e.g. Practice at 9, and keep it simple this week
setlist-note-seen-by = Everyone who has this setlist sees it, and so does anyone with its share link.

info-time = Time
info-type = Type
info-leader = Leader
info-venue = Venue
info-songs = Songs
info-created = Created
info-modified = Last Modified

## A song's details (the dialog on a song, and how long ago it was played)

song-info-heading = Song info
# Where the version shown is from, and its kind: followed by the tags “SongSelect®” and “Lead sheet”, or only “ChordPro”.
song-info-source = Source
song-info-artist = Written by
song-info-arranger = Arranged by
song-info-played-at = Original Key / Time / Tempo
song-info-key = Key: { $key }
song-info-tempo = { $tempo } BPM
song-info-copyright = Copyright
song-info-played = Times Played
# Under how many times this version was played, where others of the song's were too. { $count } counts them all.
song-info-played-song = { $count ->
    [one] The song, in any version: once
   *[other] The song, in any version: { $count } times
}
song-info-recent = Recent Plays
# In place of the list, where only other versions of the song were played.
song-info-never-played = This version hasn't been played yet.

song-info-range = Melody Range
song-info-range-none = None yet
song-info-range-add = Add a range
song-info-range-edit = Edit
# { $key } is the key the chart is in.
song-info-range-in-key = in { $key }
# { $notes } notes and { $semitones } semitones from the lowest to the highest.
song-info-range-width =
    Vocal range: { $notes ->
        [one] 1 note
       *[other] { $notes } notes
    } wide ({ $semitones ->
        [one] 1 semitone
       *[other] { $semitones } semitones
    })
# How far the range is moved to sit in the singing range: "an octave lower", "2 octaves higher".
song-info-octaves-lower =
    { $count ->
        [one] an octave
       *[other] { $count } octaves
    } lower
song-info-octaves-higher =
    { $count ->
        [one] an octave
       *[other] { $count } octaves
    } higher
# { $note } is the note, { $shown } how long it is held and { $beats } the same as a number (for "beat" and "beats").
song-info-highest =
    Highest { $note }: { $shown } { $beats ->
        [one] beat
       *[other] beats
    }
song-info-lowest =
    lowest { $note }: { $shown } { $beats ->
        [one] beat
       *[other] beats
    }

song-info-ccli = CCLI Number
song-info-songselect = SongSelect
song-info-view = View on SongSelect

# How long ago a date was, or how long until it: the dates of a song's plays, and of a setlist. { $count } is the number.
when-today = today
when-yesterday = yesterday
when-tomorrow = tomorrow
when-days-ahead =
    { $count ->
        [one] in { $count } day
       *[other] in { $count } days
    }
when-weeks-ahead =
    { $count ->
        [one] in { $count } week
       *[other] in { $count } weeks
    }
when-days-ago =
    { $count ->
        [one] { $count } day ago
       *[other] { $count } days ago
    }
when-weeks-ago =
    { $count ->
        [one] { $count } week ago
       *[other] { $count } weeks ago
    }
when-years-ago =
    { $count ->
        [one] { $count } year ago
       *[other] { $count } years ago
    }

## Deleting a Team or space everywhere

## Exporting a space, and importing an export (a zip file of its songs and setlists)

export-button = 📦 Export these songs and setlists
export-exporting = Exporting…
export-choose = 📥 Import a Chordless export…
export-include-pads = Include my pad sets ({ $count }, about { $size })
export-include-personal = Include my own settings and cues (capo, tuning, sections shown, private cues). They are private: leave this off for a file you will share.
# { $file } is the name of the file, { $size } its size.
export-done = Exported as { $file } ({ $size }).
export-failed = Exporting failed: { $reason }

export-import-legend = Import this export into { $space }
# { $space } is where the export is from, { $when } when it was made.
export-from = Exported from { $space }, { $when }: { $songs } charts, { $setlists } setlists.
export-from-pads = Exported from { $space }, { $when }: { $songs } charts, { $setlists } setlists, { $padSets } pad sets.
export-import-note = Import adds only what is missing and deletes nothing; “Reset from this export” also replaces the charts and setlists here that differ from the file's.
export-also-personal = Also put back the file's own settings and cues (capo, tuning, sections shown, private cues, songs added for the person alone). What this device already keeps is left as it is.
export-also-pads = Also upload its pad sets to Chordless. A pad set with the same name there is replaced.
export-also-pads-offline = Also upload its pad sets to Chordless (sign in first). A pad set with the same name there is replaced.
export-importing = Importing…
export-reset-start = Reset from this export…
import-failed = Importing failed: { $reason }
export-check-failed = Could not check what is here: { $reason }

# What an import did: the first clause, then each of the others that is so (a semicolon between, and a full stop at the end).
export-imported = Imported into { $where }: { $songsAdded } charts and { $setlistsAdded } setlists added, { $songsSkipped } charts and { $setlistsSkipped } setlists were already there
export-lead-sheets-added =
    { $count ->
        [one] 1 lead sheet
       *[other] { $count } lead sheets
    } added
export-personal-restored =
    your own settings and cues put back for { $count ->
        [one] 1 setlist
       *[other] { $count } setlists
    }
export-pads-uploaded = { $count } pad sets uploaded

export-reset-legend = Reset { $space } to this export
export-reset-plan = { $songsReplaced } charts and { $setlistsReplaced } setlists here will be replaced by the file's, and { $songsAdded } charts and { $setlistsAdded } setlists added. { $same } are already the same.
export-reset-only-here = { $songs } charts and { $setlists } setlists that are here and not in the file are kept: nothing is deleted.
export-reset-drive = They keep their place, so sync sends the changes as edits to the same setlists.
# { $count } things changed here after the file was made, { $labels } the first of them.
export-reset-newer = { $count } changed here after the file was made, and the file's version will replace it: { $labels }.
# The same, with { $more } not named.
export-reset-newer-more = { $count } changed here after the file was made, and the file's version will replace it: { $labels }, and { $more } more.
export-first = 📦 Export first, as a backup
export-resetting = Resetting…
export-nothing = Nothing to change
export-reset-button = Reset
export-reset-failed = Resetting failed: { $reason }
# What a reset did: the first clause, each of the others that is so, then the last sentence.
export-reset-done = Reset { $where } from the export: { $songsReplaced } charts and { $setlistsReplaced } setlists replaced, { $songsAdded } charts and { $setlistsAdded } setlists added, { $songsSame } charts and { $setlistsSame } setlists were already the same
export-reset-kept = { $songs } charts and { $setlists } setlists that are not in the file were kept
export-reset-sync = Sync sends the changes to Chordless.

## Making a Team (the page that makes a Team space, and what it asks)

## Inviting people to a Team that was just made

## A Team's CCLI licence number

## Where a Team's files are reached from

storage-copy = Copy
storage-copied = Copied

## The pages: their headings, the titles of the browser's tabs, and the notes round them

# The title of the browser's tab for each page.
title-setlist = Setlist - Chordless
title-shared = Shared setlist - Chordless
title-not-found = Not found - Chordless
title-account = Account and Teams - Chordless
title-preferences = Preferences - Chordless
title-import-songs = Import Songs - Chordless
title-church = Church - Chordless
title-space = People - Chordless
title-sign-in = Sign in - Chordless
title-import-setlist = Import a Setlist - Chordless
title-library = Song Library - Chordless
title-about = About - Chordless
title-device = This device - Chordless
title-contact = Contact - Chordless
title-speed-test = Speed test - Chordless
title-downloads-test = Downloads test - Chordless
title-join = Join a team - Chordless
title-media = Media player - Chordless

page-loading = Loading...
page-not-found = Not found
page-not-found-heading = Page not found
page-not-found-link = Go to the setlists
page-import-setlist = Import a Setlist
page-sign-in = Sign in
page-church = Church
page-space = People
page-media = Media player
page-shared = Shared setlist
page-load-failed = This page could not be loaded. Reload to try again.

# The links along the bottom of the About, This device, Preferences and Contact pages.
footer-about = About Chordless
footer-contact = Contact
footer-privacy = Privacy policy
footer-terms = Terms of service
footer-licences = Open source licences
footer-ios-debugging = iOS Debugging

about-blurb = Chordless shows the lyrics and chords of a worship set on your phone or tablet, laid out to be read while you play.
about-point-sent = <strong>Sent a setlist?</strong> Just open the link. You don't need an account, and it opens without a connection afterwards.
about-point-yours = <strong>Yours to read your way.</strong> Change the key, use a capo, or hide the chords on a verse you know.
about-point-touch = <strong>One touch while you play.</strong> Swipe to the next song, scroll the one you are on.
about-point-offline = <strong>Works without wifi.</strong> Your songs and setlists are kept on your device, and by Chordless when you sign in.
about-point-church = <strong>Made for church teams.</strong> A church shares one library of songs, and each team has its own setlists.
about-open = Open Chordless
about-made-by = Chordless is made by a software engineer who is also a church worship leader.
# The ® is as CCLI writes its names.
about-trademarks = SongSelect® and CCLI® are trademarks of CCLI. Chordless is not affiliated with CCLI, or endorsed by it.
# After the version. <device> is a link to the This device page.
about-device-link = <device>Updates, storage and repair on this device</device>

home-create = Create new setlist
home-create-submit = Create Setlist
home-create-into = Create in
home-current-upcoming = Current and upcoming
home-filter-label = Show setlists of
home-filter-all = All
home-shared = Shared with me
home-more-loading = Loading earlier setlists…
home-month-unknown = No date
# The header's button on a setlist's overview: it opens the share dialog, which can print too (share-print)
setlist-share = Share or print
# The same button while the setlist is shared by a link (to see, it has a blue dot).
setlist-share-shared = Share or print (shared now)

## Printing a setlist (docs/PRINTING.md)

# The header's button on a setlist received by link, which can only be printed
setlist-print = Print setlist
print-heading = Print setlist
print-intro = One song to a page. The print window opens next: choose "Save as PDF" there for a file, or a printer.
# The same, where this device cannot print (the installed app on an iPhone or iPad): Chordless makes a PDF to share.
print-intro-pdf = iOS does not let an installed web app print directly, so Chordless makes a PDF instead. It needs a connection, and does not support printing lead sheets, only ChordPro charts.
# The button there: first it makes the PDF, then it opens the share sheet (Print and Save to Files are in it).
print-make-pdf = Make PDF
print-share-pdf = Share PDF
print-mode-heading = What to print
print-mode-everything = Every part of every song
print-mode-everything-note = Ignores what is hidden or collapsed.
print-mode-as-set = As shown now
print-mode-as-set-note = Each part as you have it set; hidden parts are left out.
# The same, where this device cannot print and Chordless makes a PDF (lead sheets are not in it)
print-mode-as-set-note-pdf = Each part as you have it set: hidden parts left out.
# Opens the list of the setlist's songs, each with what it prints as (lyrics and chords unless changed)
# The layout of the page: the heading over three small pictures, and what each is called (read by a screen reader, in a tooltip, and as the caption under the pictures: { $columns } is 1 or 2)
print-layout-heading = Page layout
print-layout-portrait = { $columns ->
    [one] Portrait, 1 column
   *[other] Portrait, { $columns } columns
}
print-layout-landscape = Landscape, 2 columns
print-songs-heading = Choose songs and content
# The same when only the songs are chosen (each part is printed as it is shown)
print-songs-heading-as-set = Choose songs
# How many of the setlist's songs will print: { $selected } of { $total }
print-songs-count = { $selected } of { $total }
# Buttons in the list of songs: tick every song, or none
print-songs-all = All
print-songs-none = None
# A checkbox, shown only where a song has a capo set: the chords as played with the capo (as on the screen), or as written in the key
print-use-capo = Chords for the capo
# A checkbox, on to start with, where a leader's structure for a song leaves some of its sections out: they are printed after the others, in case they are sung
print-include-not-sung = Include sections that are not sung
# On the paper, the heading over those sections
print-not-sung = Not sung
# A checkbox: every colour on the page is printed black, for a black and white printer or to copy the page
print-black-and-white = Black and white (all in black)
# The choices for one song. Lyrics and chords is the default.
print-content-both = Lyrics and chords
print-content-lyrics = Lyrics
print-content-chords = Chords
print-content-sheet = Lead sheet
# Shown where a song has no lead sheet
print-no-sheet = No lead sheet for this song
# Shown where a PDF is made for a device that cannot print: it has charts only
print-no-sheet-pdf = Lead sheets cannot be printed from here, only ChordPro charts
# The setlist has no songs to print
print-empty = There are no songs to print.
print-button = Print
print-preparing = Getting the pages ready…
# A toast: the pages could not be made. The reason is behind Details.
toast-print-failed = Couldn't get the setlist ready to print.
# A toast: the Worker could not make the PDF (no connection, not signed in, or the server failed). The reason is behind Details.
toast-print-pdf-failed = Couldn't make the PDF. Check you are online and signed in, then try again.
# Under each song's title on a printed page: its key, tempo, time and capo, joined with " | ".
# { $key } is a key such as G or F#m, { $tempo } beats per minute, { $time } a time signature such as 4/4, { $capo } a fret.
print-key = Key - { $key }
print-tempo = Tempo - { $tempo }
print-time = Time - { $time }
print-capo = Capo - { $capo }
# At the foot of a printed chart that has no notice of its own. { $number } is the CCLI song number, or the church's licence number.
print-ccli-song = CCLI Song # { $number }
# After who wrote it, under the title.
print-arranger = Arranged by { $name }
print-ccli-licence = CCLI License # { $number }
# At the top of every printed page, large: where the song is in the setlist. { $number } is its place and { $total } how many songs.
print-song-of = Song { $number } of { $total }
songs-search = Search songs by title, artist, or lyrics...

# A song of another space, shown in the library. { $source } is that space.
library-select = Select a song to view

media-page-text = Pads and a click track for your setlists. These settings apply to all of them.
score-failed = The lead sheet could not be shown for this song.
toast-details = Details
toast-dismiss = Dismiss
modal-close = Close
progress-label = Progress

## A setlist that was shared by a link (what a person sees who opens one)

share-what = What is Chordless?
share-go = Go to Chordless
# <strong> is who shared it, { $owner }; { $until } is the day it ends.
share-banner = Shared with you. You can read it here, with no account.
share-banner-owner = Shared with you by <strong>{ $owner }</strong>. You can read it here, with no account.
share-banner-until = Shared with you. You can read it here, with no account, until { $until }.
share-banner-owner-until = Shared with you by <strong>{ $owner }</strong>. You can read it here, with no account, until { $until }.

# What it says when the link cannot show the setlist: a heading and a line under it.
share-loading = Opening…
share-loading-text = Getting the setlist.
share-ended = This share has ended
share-ended-text = The person who sent it stopped sharing, or it has expired. Ask them for a new link if you still need it.
share-unreachable = Can't reach the setlist
share-unreachable-text = Connect to the internet and open the link again. After that it works without a connection.
share-offline = You're offline

## When something could not be done (what a person is told when the reason is not for them)

name-save-failed = Couldn't save your name.
pads-select-failed = Couldn't use that pad set.
pads-upload-failed = Failed to upload pad set.
pads-select-zip = Please select a ZIP file to upload.
export-read-failed = Couldn't read that file.

## Errors that are written for the person who reads them (thrown as a UserError)

pads-space-unavailable = That pad set’s library is not available: pad sets are kept with a library, on Chordless
pads-no-file = Please select a pad set ZIP file.
pads-no-name = Please provide a pad set name.
# { $keys } is the notes a pad set lacks a sound for ("D, F#").
pads-missing-keys = Missing keys in pad set: { $keys }
# { $keys } is the notes whose sound is too big ("D, F#"); { $size } is the most each may be ("50.0 MB").
pads-too-big = Some pads are too big to upload: { $keys }. Each can be up to { $size }.
pads-gone = That pad set is no longer where it was kept.
pads-encrypted = Encrypted ZIP archives are not supported.

export-not-zip = That file is not a Chordless export: it is not a ZIP file
# { $name } is the file the export lacks.
export-entry-missing = That file is not a Chordless export: { $name } is missing
export-bad-manifest = That file is not a Chordless export: its manifest cannot be read
export-not-export = That file is not a Chordless export
export-too-new = That export was made by a newer Chordless: update the app to import it

pads-set-missing-key = Pad set "{ $name }" is missing key: { $key }
pads-set-missing-files = Pad set "{ $name }" is missing files for: { $keys }

## The same, when the reason is not for the person to read (it is kept for the console and the reports)

account-logout-failed-plain = Logging out failed.
account-name-save-failed-plain = Saving your name failed.
account-signin-failed-plain = Signing in failed.
add-sheet-failed-plain = Could not add the lead sheet.
email-import-create-failed-plain = Could not create the setlist.
email-import-list-failed-plain = Could not look for setlists from email.
export-check-failed-plain = Could not check what is here.
export-failed-plain = Exporting failed.
export-reset-failed-plain = Resetting failed.
import-failed-plain = Importing failed.
space-sync-failed-plain = Sync failed.
welcome-sample-failed-plain = Could not add the sample setlist.

import-songselect-failed-plain = Import from SongSelect failed.
# { $reason } is what went wrong.
share-failed = Couldn't do that: { $reason }
share-failed-plain = Couldn't do that.
share-offline-note = You're offline: connect to the internet to share.

## Songs and charts: a song's versions, a song on a card, cues and a section's controls
# (To people, a song in the library has **versions**: other words, chords or arrangement, to choose from. The same song at another time is never
# called a version: it is an earlier **chart** in its history, or this device's **copy** and the library's where both were changed.)

action-rename = Rename
action-delete = Delete
action-done = Done

versions-heading = Versions
# Opens the version's chart as text, to be changed.
versions-edit = Edit chart
versions-default = Default
# { $origin } is who made the version and when ("Added by Jo on 3/10/2026"), { $key } its key.
versions-origin-key = { $origin }, key { $key }
# What a version has of its own. { $number } is a CCLI song number.
versions-ccli = CCLI { $number }
versions-arranger = Arranged by { $name }
# Beside a version with no CCLI number of its own, of a song that has more than one: before a list of them, as the two below.
versions-report = Report as
versions-report-number = CCLI { $number }
versions-report-arranged = CCLI { $number }, arr. { $name }
# When a version was used in a setlist. { $when } is a time from the when- messages: "2 weeks ago", "tomorrow", "in 3 days".
version-last-used = Last used { $when }
version-next-used = To be used { $when }
version-not-used = Not used yet

# What a version of a song can be played as, in the list of versions (docs/DERIVED_CHARTS.md): the chords and lyrics, the bar grid and the notation.
versions-view-bars = Bar grid
versions-view-notation = Notation
versions-view-no-sheet = This version has no lead sheet
# Where a version came from, beside its name.
versions-badge-songselect = SongSelect®
versions-badge-matches = Matches lead sheet
versions-badge-based-on = Based on SongSelect®
# Opens another version of the song in the library.
versions-open = Open
versions-name = Version name
versions-label-example = Alternate
versions-admin-only = Only an admin can delete a song.
versions-delete = Delete
versions-delete-song = Delete song
versions-delete-version = Delete version
versions-confirm-archive-version = Delete this version?
versions-confirm-song = Delete this song?
versions-confirm-used =
    { $count ->
        [one] The chart stays in the setlist that uses it and is marked Deleted.
       *[other] The chart stays in the { $count } setlists that use it and is marked Deleted.
    }
versions-confirm-final = You can restore it from Deleted songs in the library’s edit mode.
setlist-deleted-song = { $title } (Deleted)
# Under a song's versions, where some setlists to come do not play its default: a heading over a list of them, each with a tick.
versions-on-another = Setlists to come that play another version
versions-plays = Plays { $version }
versions-plays-deleted = Plays { $version }, which was deleted
versions-move-help = Each setlist keeps the key and tempo it has.
# Over a list of the song's versions, to choose the one those setlists are to play.
versions-move-to = Play this one instead
versions-move-to-default = { $version } (default)
# In place of the list of setlists, where every one to come plays the version that was chosen.
versions-move-none = All the setlists to come that have this song play this one already.
versions-move = { $count ->
    [one] Play { $version } in 1 setlist
   *[other] Play { $version } in { $count } setlists
}
# { $count } is how many setlists were changed, { $version } the name of the version they now play.
versions-moved = { $count ->
    [one] 1 setlist now plays { $version }.
   *[other] { $count } setlists now play { $version }.
}
# Over a song in a setlist that was deleted from the library: alone, or where the library has the song again or in another version, which the button plays.
deleted-song = This song was deleted from the library. This setlist still has it.
deleted-song-replaced = This version was deleted from the library. This setlist still has it.
deleted-song-use = Play { $version } instead
# { $key } is the key the setlist has the song in, which stays.
deleted-song-use-key = Play { $version } instead, still in { $key }
# A button beside it, where there are several versions: opens a list of them.
deleted-song-choose = Choose another version
library-deleted-songs = Deleted songs
library-restore = Restore
library-restore-song = Restore { $title }
library-restore-song-failed = Could not restore the song
import-chart-deleted = This chart is in Deleted songs. Restore it from the library.
versions-merge = Merge another song into this one
versions-merge-which = The song to merge in
versions-merge-choose = Choose a song
versions-fill = Fill in details one is missing (artist, copyright, tempo, time) from the other. Details already there are never changed.
versions-merge-button = Merge as another version

## Editing a song's chart as text (docs/CHART_EDITOR.md)

# { $title } is the song.
chart-edit-heading = Edit { $title }
chart-edit-label = The chart, in ChordPro
chart-edit-brackets = Chords go in [brackets] before their word.
# { $key } is the key the chart is written in, whatever key a setlist has it in.
chart-edit-in-key = The chart is in { $key }.
chart-edit-saves-new = Your changes are saved as a new version, and this one stays as it is.
chart-edit-saves-here = Your changes are saved to this version.
chart-edit-no-sheet = The new version will have no sheet music and no bar grid. They stay with this one.
# What an edited version is called, until the person gives it a name.
chart-edit-name-default = Edited
chart-edit-default = Make this the song’s default
chart-edit-save-new = Save as a new version
chart-edit-empty = There are no words or chords to save.
chart-edit-identity = The title and the CCLI number say which song this is, so they can’t be changed here.
chart-edit-key = The chart needs its key, such as {"{"}key: G{"}"}, so that setlists can change it.
# The key line was changed. { $from } is the key it said, { $to } the one it says now.
chart-edit-new-key = You changed the key from { $from } to { $to }. That does not move the chords: only do this if they are written in { $to }.
# The editor opens with changes that were typed before and not saved.
chart-edit-resumed = These are the changes you had not saved.
chart-edit-start-again = Start again
chart-edit-failed = The chart could not be saved: { $reason }
# Said after "Saved as …", where the chart was edited in a setlist.
chart-edit-setlist-plays = This setlist plays it now.
# Said after "Saved as …", where it was made the song's default. { $count } is how many setlists to come play another version.
chart-edit-other-setlists = { $count ->
    [one] { $count } setlist to come plays
   *[other] { $count } setlists to come play
  } another version: change them in the song’s details.
chart-edit-setlist-waits = This setlist can play it once it is in the church’s library: choose it there with the version button.
# --- Changing chords on the lead sheet (docs/CHART_EDITOR.md, "Changing chords") ---

# What turning edit mode on says, with a button that stops it for good on this device
# $by: "mouse" or "touch", what the device is used with
edit-hint-line = { $by ->
    [mouse] Right-click
   *[touch] Press and hold
  } any line to write a cue.
edit-hint-off = Don’t show again
# $sections: "Verse 1 and Verse 2"
chord-sung-in = The lead sheet prints it once, so it changes everywhere it is sung: { $sections }.
words-label = Words
words-hint = Hyphens show where a word moves to the next note.
words-sung-in = The lead sheet prints some of these words once, so they change everywhere they are sung: { $sections }.
# { $text }: the words it is about, as they were typed. { $notes }: how many notes they are sung on
words-wrong-word = “{ $text }” is not a word that a chart can have.
words-wrong-divide = “{ $text }” is sung on { $notes } notes. Show where it divides, like mer-cy.
words-wrong-extra = There is no note for “{ $text }”.
words-wrong-missing = { $notes ->
    [one] There is a note with no word now: it was “{ $text }”.
   *[other] There are { $notes } notes with no words now: they were “{ $text }”.
  }
# { $pieces }: how many there are to go on them
words-wrong-notes = “{ $text }” has { $pieces ->
    [one] 1 piece
   *[other] { $pieces } pieces
  }, and goes on { $notes ->
    [one] 1 note
   *[other] { $notes } notes
  }.
words-other-length = For more syllables or fewer, use “Edit as text”: it can have any words, and makes a version with no sheet music.
chords-label = Chords
chords-hint = Tap a chord to change it.
chord-label = Chord
chord-wrong = That is not a chord. Try something like Am7, Gsus4 or D/F#.
chord-none = No chord
chord-add = Add a chord
chord-add-where = Where does it go?
chord-add-tap = Tap the + over a word, or over part of one.
# $word: the word or the part of one that it goes over
chord-add-on = Add a chord on “{ $word }”
chord-add-not = Don’t add one
# --- Changing a song itself (docs/CHART_EDITOR.md, "The song editor") ---

song-bar-edit = Edit song
song-bar-edit-label = Edit the song’s words and chords in the library
song-editor-what = What are you doing?
song-editor-fix = Fixing a mistake
song-editor-fix-is = A wrong word or chord. It’s put right in the song itself, in every setlist that has it.
song-editor-fix-cannot = This song’s chart no longer matches its lead sheet, so it can only be changed as a new version.
song-editor-version = Making a new version
song-editor-version-is = Your own words or chords. The original stays as it is.
# $title: the song's
song-editor-fixing = Fixing { $title }
song-editor-new-version = New version of { $title }
song-editor-fix-save = Fix the song
song-editor-fix-saves = This changes the song for everyone who has it.
# $count: how many setlists have the song, past ones too
song-editor-fix-setlists = { $count ->
    [one] It is in 1 setlist.
   *[other] It is in { $count } setlists.
  }
song-editor-fix-back = You can go back to the original in the song’s details.
versions-fixed = Mistakes in it have been fixed here.
# $count: how many
versions-fixed-unfit = { $count ->
    [one] 1 fix no longer fits, as the lead sheet has changed there.
   *[other] { $count } fixes no longer fit, as the lead sheet has changed there.
  }
versions-fixed-back = Go back to the original
toast-song-fixed = Fixed { $title }.
toast-song-original = { $title } is as it first was.
toast-song-original-failed = Couldn’t go back to the original.
song-editor-hint = Tap the line you want to change
# $key: the key the song is shown in
song-editor-key = The chords are in { $key }.
song-editor-more = To add or take out words, lines or sections:
song-editor-as-text = Edit as text
song-editor-everywhere = The chart, the bars and the sheet music all have your changes.
song-editor-use-here = Use it in this setlist
song-editor-changes = What you changed
# $count: how many
song-editor-count = { $count ->
    [one] 1 change
   *[other] { $count } changes
  }
action-next = Next
action-back = Back
toast-chart-open-failed = Could not open the chart.
toast-chart-not-saved = Your changes to the chart are not saved yet. Press Edit chart again to go on with them.
# { $version } is the name of the version.
toast-chart-saved = Saved as { $version }.
toast-chart-undo-failed = Could not undo the change to the chart.

## Choosing a version of a song, to open it or add it to a setlist (docs/SONG_VERSIONS.md, "Finding a song")
version-choose-heading = Versions of { $title }
version-choose-key = Key { $key }
version-choose-found = Matches your search
# Under the list: a button to edit the song itself, and a link to rename, delete or merge the versions.
version-choose-edit = Edit this song’s words and chords
version-choose-manage = Manage this song in the library

## A song's structures, in its info dialog: the orders its sections are sung in (docs/RECONCILE.md, "Structures")

structures-heading = Structure
structures-intro = The order the song's sections are sung in. A leader who sets the structure of this song in a setlist starts from the default.
# Over the structures in the library, for whoever may change them: this is no trying out. { $church } is the church's name.
structures-library-church = What you change here changes the song in the library, for everyone in { $church }. A setlist that has its own structure for the song keeps it.
# The same for a song's other details, its versions and its melody range.
library-change-church = What you change here changes the song in the library, for everyone in { $church }.
# Of its structures, in a person's own library.
structures-library-own = What you change here changes the song in your library. A setlist that has its own structure for the song keeps it.
# After a structure was saved, removed or made the default in the library: with an Undo button beside it.
structure-changed = Changed in the library.
# Where each structure came from, as its heading. The chart's is only offered where there is none from a lead sheet: an order Chordless works out.
structure-name-sheet = SongSelect lead sheet
structure-name-chart = Suggested from the chart
structure-name-edited = Edited
# Beside the song's default structure: the one a leader starts from when they set the song's structure in a setlist.
structure-default = Default
# Why the lead sheet's structure may be wrong, under it.
structure-why-ending-mark = A 1st ending on the SongSelect lead sheet is marked on its first bar only, so it may be read wrong: check it against the lead sheet.
structure-why-missing-section = It leaves out a section of the song’s chart that has words.
# Under the lead sheet's structure, for a lead sheet that has no names over its sections.
structure-names-from-chart = The SongSelect lead sheet doesn’t name its sections, so these are the ChordPro chart’s names.
# The one section of a song that has a single section with no name.
structure-whole-song = Whole song
# The buttons on a structure.
structure-use = Make default
structure-edit = Edit
structure-remove = Remove
# Editing a structure: its sections, one a line, in the order sung; { $section } is a section's name ("Chorus 1").
structure-move-up = Move { $section } up
structure-move-down = Move { $section } down
structure-take-out = Take { $section } out
# How many times a section is sung in a row, beside it.
structure-times = ×{ $times }
# Where the song changes key in the order its sections are sung in: up, or down, to this key. As short as it can be.
structure-key-up = ↑{ $key }
structure-key-down = ↓{ $key }
# The same, for a screen reader.
structure-key-change = Key change: { $key }
# The count beside a section being edited, for a screen reader.
structure-times-label = { $section }, { $times ->
    [one] once
   *[other] { $times } times
  }
structure-fewer = Sing { $section } one time fewer
structure-more = Sing { $section } one more time
structure-add = Add a section
structure-add-choose = Choose a section
structure-save = Save
# The same button where a song's structure is changed in the library, for every setlist that has none of its own.
structure-save-library = Save to library
structure-needs-a-section = A structure needs at least one section.

## Who has what a control changes: only said of a team's setlists and songs, where there is somebody else

# Over the key and the tempo, where a change of them is for everyone who has the setlist.
for-everyone = For everyone
# Beside the name of a list (Capo, Show) whose choice is the person's own.
for-just-you = Just you
# For a screen reader, and as a tooltip: a button ({ $label }) that changes something for everyone. The button has a coloured edge.
label-for-everyone = { $label }, for everyone
## The bar under a song's header, in edit mode: what everyone has (the song's structure) on the left, each person's own on the right

# For a screen reader: the bar as a whole.
song-bar-label = This song
# On a tablet, beside the icons: the song's structure (where it has none), and a cue on the whole song.
song-bar-structure = Structure
song-bar-note = Note
# The button that opens the song's versions, to choose which one this setlist has.
song-bar-version = Version
# For a screen reader, and as a tooltip: the version button.
song-bar-version-label = Choose the version for this setlist
# The same, for someone who can edit the song from there too.
song-bar-version-edit-label = Choose the version for this setlist, or edit the song
# For a screen reader, and as a tooltip: the note button, and the same where the song has a note already.
song-bar-note-label = Add a note on the whole song
song-bar-note-change-label = Change the note on the whole song
# Each person's own, for a screen reader and as a tooltip: { $value } is what is chosen ("Lyrics and chords").
song-bar-show = Show: { $value }
# The instrument pitch of a setlist, on its overview: { $value } is what is chosen ("B♭").
song-bar-pitch = Instrument: { $value }
# The headings of the bar's lists.
song-bar-show-heading = Show
# How the song is shown, in full in the list (the short ones are settings-display-*).
song-bar-show-both = Lyrics and chords
# How the song is shown, where its sections are shown different ways (some with chords, some without).
song-bar-show-mixed = Mixed

## The bar under the header of a setlist's overview, in edit mode: how the person plays this setlist

# For a screen reader: the bar as a whole.
setlist-bar-label = This setlist
# The guitar's tuning for the setlist, on its button (for a screen reader, and as a tooltip) and in the line above the songs where it
# is not standard: { $value } is the tuning ("E♭ standard (-1)").
setlist-bar-tuning = Tuning: { $value }

# A section's short code, in the order a song is sung ("V1 PreC1 C×2 B Tag"). One for each kind of section, no two the same.
# A number goes after it ("B1", "Inst2"). The commonest are one letter, and the rest are long enough to be told apart at a glance.
section-code-verse = V
section-code-pre-chorus = PreC
section-code-chorus = C
section-code-post-chorus = PostC
section-code-bridge = B
section-code-intro = Intro
section-code-instrumental = Inst
section-code-interlude = Inter
section-code-turnaround = Turn
section-code-ending = End
section-code-outro = Out
section-code-tag = Tag
section-code-vamp = Vamp
section-code-riff = Riff
section-code-coda = Coda

## A song's structure in a setlist: the order its sections are sung in, set by a leader (docs/RECONCILE.md, "Structures")

# On a song in a setlist's edit mode, where it has no structure; and the heading of the dialog that sets one.
song-structure = Song structure
# The heading of the dialog that sets a song's structure in a setlist; { $title } is the song's.
song-structure-heading = Song structure: { $title }
# On a song in a setlist's edit mode, where it has one, for a screen reader: { $summary } is its sections in order ("Verse 1, Chorus ×2").
song-structure-label = Song structure: { $summary }
song-structure-intro = The order this song's sections are sung in. What you change is for this setlist only. Sections you leave out are hidden.
# Under each of the song's structures: opens it to be edited, for this setlist.
song-structure-start = Edit structure
# While editing one, where the song has several in the library: back to the list of them.
song-structure-again = Choose another structure
# Takes away this setlist's own structure for the song.
song-structure-remove = Use the library’s structure
song-structure-removed-note = This setlist has its own structure for the song. If you use the library’s, what was changed here is lost.

## A song's history: what changed, by whom, and putting an earlier version back
history-heading = History
history-offline = History needs a connection.
history-loading = Loading the history…
history-empty = Nothing has changed yet.
history-load-failed = Couldn't load the history.
history-who-you = You
history-who-someone = A member
history-who-gone = A former member
# { $who } is the person's name.
history-import = { $who } added it
history-version = { $who } added it as another version
history-edit = { $who } edited it
history-regenerate = { $who } made the chart again from its lead sheet
history-rename = { $who } renamed it
history-default = { $who } made it the default
history-delete = { $who } deleted it
history-restore = { $who } restored it
history-revert = { $who } put back an earlier chart
history-baseline = Starting point
history-baseline-detail = The chart before the first change.
# { $from } and { $to } are the titles.
history-rename-detail = “{ $from }” became “{ $to }”.
history-compare = Compare
history-restore-song = Restore song
history-current = Now
history-previous = Before
history-close = Close
history-restore-chart = Restore this chart
history-confirm-heading = Put back this earlier chart?
history-confirm-message = The chart as it is now stays in the history, so this can be undone. The title, key and licence are not changed.
history-keep = Keep the chart as it is now as a separate version
history-keep-name = Version name
# { $who } is the person who last changed the chart, { $date } the day.
history-keep-label = Edited by { $who }, { $date }
history-restore-button = Restore
toast-history-restored = Restored.
toast-history-undo = Undo
toast-history-restore-failed = Couldn't restore that chart.
toast-history-conflict = The song changed elsewhere. Look at the history again.

## A church's activity feed: what changed in its library
title-church-activity = Activity - Chordless
page-church-activity = Activity
activity-link-heading = Activity
activity-link-text = What changed in the library
activity-link-new = { $count } new since you last looked
activity-back = Back to the church
activity-offline = The activity needs a connection.
activity-loading = Loading the activity…
activity-failed = Couldn't load the activity.
activity-empty = Nothing has changed in the library yet.
activity-no-match = Nothing matches. Clear the filters.
activity-new-since = { $count } new since you last looked
activity-filter-kind = What changed
activity-kind-all = All changes
activity-kind-imports = Added
activity-kind-edits = Edited
activity-kind-deletions = Deleted and restored
activity-filter-person = Who
activity-person-all = Everyone
activity-filter-song = Song
activity-song-search = Any song
activity-import = { $who } added { $title }
activity-import-many = { $who } added { $count } songs
activity-version = { $who } added another version of { $title }
activity-edit = { $who } edited { $title }
activity-regenerate = { $who } made the chart of { $title } again from its lead sheet
activity-rename = { $who } renamed { $title }
activity-default = { $who } made another version of { $title } the default
activity-delete = { $who } deleted { $title }
activity-restore = { $who } restored { $title }
activity-revert = { $who } put back an earlier chart of { $title }
activity-song-gone = a song that is no longer here
activity-open = Open
activity-close = Close
activity-more = Load older
activity-kind-people = People joining and leaving
activity-you = you
activity-someone = someone
activity-person-member = a member
activity-person-gone = a former member
activity-role-admin = an admin
activity-role-writer = a worship leader
activity-role-reader = a member
# { $person } is who was invited: their address, which only an admin sees, or "someone".
activity-invited = { $who } invited { $person } as { $role }
activity-joined = { $who } joined as { $role }
# { $person } is who was removed.
activity-removed = { $who } removed { $person }
activity-left = { $who } left the church
activity-digest-label = Email me a daily summary of changes to the library
activity-digest-hint = One email a day, to the address you signed in with, and only on a day when something changed. It lists the songs and what happened to them, never lyrics or charts.
toast-activity-digest-failed = Couldn't change the daily email.

card-clash = Changed in two places
card-clash-title = This song was changed on this device and in the library. Open it to choose which copy to use.
card-local = Just me
card-local-title = Added on this device only
card-remove = Remove song
card-lyrics = Lyrics
# In place of a version's name, on the card of a song that has two or more to choose from.
card-versions = { $count } versions
# Before the name of the version a search found.
card-version-found = Version
# { $source } is the setlist the song was last played in.
card-from = From { $source }

# What a cue is about ("on “grace”", "on this line"), and its form.
cue-label = Cue
cue-heading-new = New cue on { $about }
cue-heading = Cue on { $about }
cue-text-label = Cue text
cue-example = e.g. drums in, drop out
# The same form, for the one on the whole song: a note
song-note-label = Note
song-note-heading-new = New note on this song
song-note-heading = Note on this song
song-note-text-label = Note text
song-note-example = e.g. acoustic only, build slowly
cue-seen-by = Seen by
cue-seen-me = Just me
cue-seen-everyone = Everyone
cue-hint-cannot-share = Only people who can edit the setlist can share a cue with everyone.
cue-hint-shared = Everyone who has this setlist sees it.
cue-about-section = this section
cue-about-line = this line
cue-about-bar = this bar
# $section: the section's name
cue-about-bar-of = a bar of { $section }
# { $text } is the word or the section's name.
cue-about-quoted = “{ $text }”

diff-label = Songs to compare

# A section of a song: its name when it has none, and the buttons that show what it holds (icons: these are said by section-show-in).
section-numbered = Section { $number }
section-show-options = Show content options
section-all = All
section-lyrics = Lyrics
section-chords = Chords
section-melody = Melody
section-none = None
# { $what } is one of the five above, { $section } the section's name.
section-show-in = Show { $what } in { $section }
section-melody-shown = Showing the melody
# Beside a section's name where the song changes key there (a modulation), { $key } the key it goes to, as played ("A").
section-key-change = Key: { $key }
section-melody-has = The lead sheet has the melody for this part
section-expand = Expand section
section-collapse = Collapse section

## Sharing a setlist (a link, or the list of its songs), and what is sent with them

# { $title } is the setlist's name and date.
share-subject = Setlist: { $title }
share-message = Chordless setlist: { $title }.
# { $url } is where the app is.
share-signature = Sent from Chordless: { $url }
share-heading = Share this setlist
share-mode-link = Link / QR
share-mode-list = Song list
# The button at the foot of the share dialog: it closes it and opens the print dialog
share-print = Print or save as PDF
share-list-text = The details and songs as text, with CCLI numbers, to paste into a message.
share-list-label = Song list
share-list-copy = Copy song list
share-list-email = Email song list
# <account> is a link to the Account and Teams page.
# In the share dialog of a setlist in a space that has been moved to Chordless: new links and updates are not available yet.
share-checking = Checking whether it is shared…
# A link to a setlist in a space stored on Chordless: there is nothing to update, it always shows the setlist as it is.
share-server-point-3 = Guests see the current setlist. Guest access ends two weeks after the setlist date.
# { $date } is when the link stops working.
share-server-ends = Guest access ends after { $date }. Team members can still use this link.
share-members-only = Anyone who already has access in Chordless can open this link.
share-sign-in = Move this Personal Space to Chordless on the <account>Account and Teams page</account> to share this setlist by link.
share-link-text = Guest access lets you share outside your church or team.
share-link-point-1 = They need no account or install, and can keep it on their phone.
share-link-point-2 = They can read it, but not change it.
share-link-point-4 = Anyone with the link can open it. You can stop sharing at any time.
share-create = Enable guest access
share-making = Making link…
share-link-label = Share link
share-copy-link = Copy link
share-to = Share to…
share-whatsapp = WhatsApp
share-gmail = Email (Gmail)
share-qr = QR code for the share link

# Opening a link in Safari or pasting it into the installed app.
setlist-link-heading = Open this setlist
setlist-link-sign-in = Sign in to open this setlist
setlist-link-handoff = If you use the installed app, copy the link, then open Chordless and choose Open setlist link from the menu.
setlist-link-copy-for-app = Copy link for the installed app
setlist-link-open-here = Open here
setlist-link-open = Open setlist link
setlist-link-paste = Paste a Chordless setlist link
setlist-link-open-button = Open setlist
setlist-link-invalid = Paste a Chordless setlist link.

# The first lines of the song list a person pastes into a message.
songlist-heading = Songs for { $date }
songlist-leader = Worship Leader: { $leader }

# What is said with an invitation to a Team, by the share sheet, WhatsApp or email.
invite-send = Send…
invite-subject = Join { $team } on Chordless
# { $team } is the Team, { $role } the role with its article ("a worship leader").
invite-message-intro = You are invited to join { $team } on Chordless as { $role }.
invite-message-open = Open the link and sign in with your email address or a Google account: it does not have to be { $email }. The link works once, for a week.
# For an admin, whose invite only works with its address
invite-message-admin = Open the link and sign in with { $email }: this invite only works with that address. The link works once, for a week.

    Then sign in with the Google account { $email }; the link works once, for a week.

# The page an invite's link opens (/join/<code>), and where a code is typed (/join). { $team } is a team, { $church } its
# church, { $role } the role with its article ("a worship leader"), { $email } the address the invite was sent to.
invite-join-heading = Join with an invite
invite-join-link = Join church with invite code
invite-join-enter = Enter the invite code from the email or message you were sent.
invite-join-code-label = Invite code
invite-join-continue = Continue
invite-join-bad-code = That is not an invite code. It is 8 letters and numbers, such as KXR7-M2QD.
invite-join-looking = Looking up your invite…
invite-join-invalid = This invite has been used, has run out, or the code is not right. Check the code, or ask for a new invite.
invite-join-failed = The invite could not be looked up: { $reason }
invite-join-welcome = You are invited to join { $team } at { $church } as { $role }.
invite-join-admin = This invite is for { $email }: sign in with that address to join.
invite-join-choose = Where do you want to join? If you use Chordless as an app from your Home Screen or Dock, it keeps its own sign-in and songs, apart from this browser's, so join in the app with the code instead.
invite-join-here = Join in this browser
invite-join-app = I use the installed app: show me the code
invite-join-code-intro = Enter this code in Chordless to join { $team }.
invite-join-copied = The code is copied.
invite-join-copy-by-hand = Copy the code by hand.
invite-join-copy-button = Copy the code
invite-join-code-steps = Open Chordless from your Home Screen or Dock, choose "Join church with invite code" (on the welcome page, or the Churches page under Account), and enter this code. It works once, so do not also join in this browser.
invite-join-instead = Join in this browser instead
invite-join-signin = Sign in to join:
invite-join-button = Join { $team }
invite-join-joining = Joining…
invite-join-joined = You have joined { $team }.
invite-join-other-address = This invite is for { $email }, not the address you are signed in with. Sign in with that address to join.

## Contact, and the usage reports

contact-tell-heading = Tell us
# { $address } is the address the email goes to.
contact-tell-text = A problem, a song that does not look right, or an idea. This starts an email to { $address }, which you send yourself: Chordless keeps no messages.
contact-message = Your message
contact-details-heading = What goes with it
contact-details-text = So we do not have to ask. It is added under your message, and says nothing about your songs.
contact-write = Write the email
contact-copy = Copy the details

## Downloads test

# A page to try by hand, on a phone, whether Chordless can see what was just downloaded. The heading of the page, and of the link to it on the Speed test page.
downloads-test-page = Downloads test
downloads-test-link-text = Can Chordless see the songs you have just downloaded? Try it on this device.
downloads-test-link = Open the Downloads test
downloads-test-intro = This tries whether Chordless can see what you download from SongSelect. It only looks: nothing is imported, and nothing it reads leaves this device.
downloads-test-folder-heading = 1. Give it the folder
# { $folder } is the name of the folder.
downloads-test-folder = It has been given “{ $folder }”.
downloads-test-choose = Choose the Downloads folder
downloads-test-get-heading = 2. Download a song
downloads-test-get-text = Download a ChordPro and a lead sheet, then close SongSelect to come back here.
downloads-test-open = Open SongSelect ↗
downloads-test-results-heading = 3. What it found
downloads-test-look = Look now
downloads-test-copy = Copy the results
downloads-test-clear = Start again

## Speed test

# The heading of the page, and of the link to it on the Contact page.
speed-test-page = Speed test
speed-test-heading = Is Chordless slow on this device?
speed-test-intro = This runs through one of your setlists as you would use it: each song in turn, moved to and scrolled to its end, and then the whole setlist again. It times how smoothly it goes, which shows us where it is slow. Choose a team, then one of its setlists. A long one takes a few minutes. Keep the screen on, and do not run it during a service. Touch the screen to stop it.
# <privacy> is a link to the privacy page, where the reports are turned off.
speed-test-private-on = When it finishes, the timings are sent to us with the app's anonymous usage reports, under your Support ID. They say which song only by its place in the setlist (song 3, say), and nothing of its title, words or chords. You can turn the reports off on the <privacy>privacy page</privacy>, and nothing is sent.
# <privacy> is a link to the privacy page, where the reports are turned on.
speed-test-private-off = Usage reports are off, so nothing is sent from here. The results say which song only by its place in the setlist: you read them, and send them to us if you choose. You can turn the reports on at the <privacy>privacy page</privacy>.
speed-test-low-power-label = Is Low Power Mode on? (A page cannot tell: it is in Settings, under Battery, and slows the screen down.)
speed-test-low-power-unknown = I do not know
speed-test-low-power-on = Yes, it is on
speed-test-low-power-off = No, it is off
speed-test-note-label = Anything else we should know? (The battery is low, a lot of apps are open, which songs feel slow.) This is not in the usage reports: it is only in the results you copy or email.
speed-test-setlists-heading = Choose a setlist to test with
# Above the list of the person's spaces (their Teams and Personal space), when they have more than one.
speed-test-space-label = Whose setlists
speed-test-setlists-loading = Finding your setlists…
speed-test-setlists-none = There are no setlists here to test with.
# Over the setlist while the test runs. { $song } of { $songs } is the song being timed; { $pass } of { $passes } is which time through the setlist.
speed-test-running = Speed test: song { $song } of { $songs }, round { $pass } of { $passes }.
speed-test-opening = Speed test: opening the setlist.
speed-test-touch-to-stop = Touch the screen to stop.
# { $reason } is what went wrong, as the browser says it.
speed-test-failed = The test could not finish: { $reason }
speed-test-done-heading = The results
# Shown above the results when the timings were sent as usage reports.
speed-test-sent = The timings were sent to us, as anonymous usage reports under your Support ID. You do not have to send anything else.
# Shown above the results when usage reports are off.
speed-test-not-sent = Usage reports are off, so nothing was sent. To send these to us, copy them or write the email.
speed-test-done-text = They have your Support ID and your device's details in them, and say which song only by its place in the setlist. You can send them to us with a message if you like.
speed-test-copy = Copy the results
speed-test-write = Write the email
speed-test-link-heading = Is it slow?
speed-test-link-text = The speed test runs through one of your setlists on this device, times how smoothly it goes, and makes a report you can send us.
speed-test-link = Run the speed test

usage-toggle = Send anonymous usage reports from this device
# <code> is the number. { $id } is the support ID.
usage-support-id = Support ID: <code>{ $id }</code>
usage-reset = Reset
# <contact> is a link to the Contact page.
usage-text = If you ask for help, this is how your reports are found. Reset makes a new one. <contact>Contact us</contact> adds it for you.

## Uploading a set of pad sounds

padup-name = Pad set name
padup-name-example = e.g. Warm Pads - Churchfront
padup-save-to = Save to
padup-team = Everyone in the team can use it
padup-file = Zip file of the pads
# { $name } is the file chosen.
padup-selected = Selected: { $name }
padup-uploading-label = Uploading pad set
padup-uploading = Uploading…
padup-upload = Upload pad set

## Joining a Team with an invite link (the rest of the page), a space's people, the tabs, the library's filter and a space's page

people-reading = Reading…
people-not-here = This library is not on this device.
people-person-label = Person
people-people-label = People
people-leaders-text = The people who lead setlists here. Two spellings of one person are put right by merging one into the other.
# Added after the sentence above, with a space, for someone who may not change them.
people-leaders-read-only = This space is view only, so the people cannot be changed.
people-nobody = Nobody leads a setlist here yet.

filter-label = Libraries to show
filter-spaces = Libraries:
# The toggle over the library's list for only the songs with no lead sheet. { $count } is how many there are.
filter-no-lead-sheet = No lead sheet ({ $count })

space-back = ← Account and Teams
space-page-missing = That library is not on this device.
# A church's team, on its page: its people, roles and licence are the church's, on the church's page (a link follows).
space-page-church = This team belongs to its church. Its people, their roles and the CCLI licence are on the church's page.
space-page-church-link = Open the church's page

# The icon in a setlist's header: grey or filled for whether changes other devices make arrive at once; a leader presses it to move everyone to the song
live-status-connected = Changes from other devices arrive at once
live-status-connecting = Reaching the other devices
live-status-offline = Changes from other devices arrive within a minute
live-status-lead = Move everyone to this song
# { $count } is how many other devices have this setlist open (at least one); a leader's icon says it
live-status-others = { $count ->
    [one] { $count } other device has this setlist open
   *[other] { $count } other devices have this setlist open
}
live-status-lead-others = { $count ->
    [one] Move everyone to this song ({ $count } other device)
   *[other] Move everyone to this song ({ $count } other devices)
}
live-lead-failed = Could not reach the other devices
cue-shared-title = Shared with everyone
cue-private-title = Just you
card-last-played = Last played { $when }
leader-email-invalid = That does not look like an email address.
leader-email-theirs = They have that address already.
leader-email-other = { $name } has that address already: merge them to join the two.
add-song-load-failed = Couldn't load the songs. Please try again.
add-song-add-failed = Couldn't add the song.
google-script-offline = Couldn't load Google sign-in. Are you offline?
google-in-use = That Google account is already used by another Chordless account.
session-ended = You've been signed out of Chordless. Your songs and setlists are still on this device.
session-ended-sign-in = Sign in
setlist-not-found = That setlist is not on this device.

# Moving a device to libraries (docs/DEVICE_LIBRARIES.md)
library-sync-heading = Updating your library
library-sync-message = Chordless is checking the songs and setlists on this device against the server. This happens once, after an update.
library-sync-progress = Checking { $done } of { $total }…
library-sync-skip = Skip for now
library-sync-later = Your library is not checked against the server yet. It will be the next time you are online.
library-sync-failed = Your library could not be checked against the server. Your songs and setlists are safe on this device, and it will try again.

# D1 space data sync
space-data-conflict = Another device changed the same details. Your later changes were kept.

# The name of the version of a song that keeps what was changed on this device, when the person chooses the library's version of a song that was changed in two places (docs/SONG_CLASH.md)
library-clash-kept-version = From this device

# The page where the person chooses between the two versions of a song that was changed in two places (docs/SONG_CLASH.md)
title-song-clash = Choose a copy - Chordless
page-song-clash = Choose a copy

# Where the other version is, in the sentences of that page: a Personal space's library, a church's (named, when its name is known: { $church }), and a church's not named
song-clash-library-personal = your library
song-clash-library-church = { $church }'s library
song-clash-library-church-unnamed = your church's library

# The heading of the page; { $title } is the song
song-clash-heading = "{ $title }" was changed in two places

# Under the heading; { $library } says where the other version is (song-clash-library-personal, song-clash-library-church)
song-clash-intro = This device and { $library } each have their own copy. Until you choose, this device keeps showing its own, and nothing is overwritten.

# The tabs of the two charts, and the columns of the details that differ; { $library } as above
song-clash-on-device = On this device
song-clash-in-library = In { $library }

# Under the intro: the lines of the chart that are on one side and not the other; { $library } as above. The lines are the chart's own
song-clash-lines-device = Only on this device
song-clash-lines-library = Only in { $library }

# After the lines of one side, when there are more than are shown; { $count } is how many more
song-clash-lines-more = { $count ->
    [one] …and 1 more line
   *[other] …and { $count } more lines
}

# The button that opens the two whole charts, to look at them one after the other
song-clash-show-charts = Look at both charts

# The details of a song that differ between the two versions, one line each: what it is called
song-clash-field-title = Title
song-clash-field-key = Key
song-clash-field-version = Name of this version
song-clash-field-default = Shown first
song-clash-field-origin = Where it came from
song-clash-yes = Yes

# Where a song came from, as the details that differ say it (a name not here is shown as it is)
song-clash-origin-songselect = SongSelect
song-clash-origin-lead-sheet = SongSelect lead sheet
song-clash-origin-typed = Typed or pasted
song-clash-origin-file = A file
song-clash-no = No
song-clash-nothing = None

# The first choice: send this device's version; { $library } as above
song-clash-use-device = Use the copy on this device
song-clash-use-device-text = { $library } will be changed to match this device. What it has now stays in the song's history.

# The second choice: take the library's version; { $library } as above
song-clash-use-library = Use the copy in { $library }
song-clash-use-library-text = This device will change to match it.
song-clash-use-library-text-details = This device will change to match it. The details on this device are replaced.

# The two things that can happen to this device's chart when the library's version is taken
song-clash-keep = Keep the copy on this device as a separate version of the song
song-clash-discard = Discard the changes made on this device

# Shown when discarding is chosen; { $title } is the song
song-clash-discard-warning = This device's changes to "{ $title }" will be deleted. This can't be undone.

# The second choice's button when discarding is chosen; { $library } as above
song-clash-discard-and-use-library = Discard and use the copy in { $library }

# Leave without choosing
song-clash-later = Decide later

# Told after a choice; { $title } is the song, { $library } as above
song-clash-done-device = "{ $title }" in { $library } now matches this device.
song-clash-done-library = "{ $title }" on this device now matches { $library }.
song-clash-done-library-kept = "{ $title }" on this device now matches { $library }. What was on this device is kept as a separate version of the song.

# Shown instead of the choice when the song does not need one (it was chosen already, or the two have come to the same)
song-clash-none = This song does not need a choice now.
song-clash-back = Back to the song

# Shown while the other version is being fetched, and when it cannot be
song-clash-loading = Looking at the two copies…
song-clash-failed = The two copies could not be compared. Your changes on this device are safe.

# A toast when a choice could not be made, with the reason behind Details; nothing was changed
song-clash-choice-failed = That choice could not be made. Nothing was changed.

# The banner over a song that was changed in two places, a link to the page where the person chooses (docs/SONG_CLASH.md)
song-clash-banner = This song was changed in two places. Choose which copy to use.

# A toast when songs were found changed in two places; { $count } is how many wait for a choice, { $title } the song when it is one
toast-song-clash = { $count ->
    [one] "{ $title }" was changed in two places. This device keeps its own copy until you choose.
   *[other] { $count } songs were changed in two places. This device keeps its own copies until you choose.
}
action-song-clash-choose = Choose

# The page that lists the songs waiting for a choice
song-clash-list-heading = Songs changed in two places
song-clash-list-empty = No songs are waiting for a choice.
song-clash-list-item = Choose a copy of "{ $title }"

# Shown when the person chooses between the two versions of a song changed in two places, and the library's has changed again since the page showed it (docs/SONG_CLASH.md)
library-clash-changed = This song was changed again in the library while you were choosing. Look at it again, and then choose.

space-data-refused = This change is saved on this device, but could not be synced.
# Details of a sync that left songs out; { $count } is how many. Why follows, in brackets
library-songs-not-synced = { $count ->
    [one] A song could not be synced. The others were. A newer version of Chordless may be able to.
   *[other] { $count } songs could not be synced. The others were. A newer version of Chordless may be able to.
}
# Details of a sync that left out setlists that a newer version of the app wrote; { $count } is how many
space-data-not-read = { $count ->
    [one] A setlist was changed in a newer version of Chordless. Update the app to see it.
   *[other] { $count } setlists were changed in a newer version of Chordless. Update the app to see them.
}
library-song-sync-conflict = A song changed on another device. This device's copy is safe; resolve the difference before syncing again.
space-data-get-song = Get this song
space-data-missing-song = The chart is not on this device yet.

# Church administration
church-console-title = Organisations and churches
church-console-setup = Your church's teams share setlists and songs.
church-console-churches = Your churches
church-console-back = Back to your account
church-console-missing = You are not a member of this church, or it is not there any more.
church-console-offline = You need to be online to change the church.
church-console-leave = Leave this church
church-console-confirm-leave = Leave { $name }? You will no longer see its teams, setlists and songs on this device. An admin can invite you again.
church-console-left = You have left { $name }.
church-no-song-copy = Songs cannot be copied between a church and another library.
share-no-song-copy = A song in a shared setlist stays in that setlist: it cannot be added to a library.
title-churches = Organisations and churches - Chordless
church-console-signin = Sign in on the Account page, then open this link again.
church-console-loading = Loading churches…
church-console-new = Register an organisation or church
church-console-name = Church name
church-console-country = Country
church-console-city = City or town
church-console-postcode = Postcode or ZIP (optional)
church-console-licence = CCLI licence number (optional)
church-console-licence-missing = Add your CCLI licence number when you have it.
church-console-matches = A church with this number may already exist: { $names }. Ask an admin for an invitation if it is yours. The number may be incorrect. Create this church anyway?
church-console-create = Register
church-console-save = Save changes
church-console-teams = Teams
church-console-country-choose = Choose a country
# { $church } is the name of the church the team would be moved into.
# { $team } is the team, { $church } the church. Asked before the move.
# { $team } is the team that was moved into the church.
church-console-team-name = New team name
church-console-team-add = Add team
church-console-archive = Archive
church-console-restore = Restore
church-console-delete = Delete
church-console-invite = Invite someone
church-console-email = Email address
church-console-role = Role
church-console-invite-create = Create invitation
church-console-invite-copy = Copy invitation link
church-console-invite-copied = Invitation link copied.
church-console-join = Join this church
church-console-join-button = Accept invitation
church-console-joined = You have joined the church.
church-console-failed = Could not complete that action.
church-console-confirm-heading = Please confirm
church-console-confirm-delete = Delete { $name } for good? Its setlists are deleted with it, and this cannot be undone. The church's songs are kept.
church-console-confirm-archive = Archive { $name }? Its setlist history will be kept.
# { $email } is the address the invitation is for.
church-console-confirm-cancel-invite = Cancel the invitation to { $email }? Its link stops working.
church-console-confirm-remove = Remove { $name } from the church?
church-console-confirm = Confirm
church-console-admin = Admin
church-page-details = Edit details
# { $number } is the church's CCLI licence number.
church-page-ccli = CCLI licence { $number }
church-page-details-heading = Church details
church-team-edit-heading = Edit team
church-team-name = Team name
church-team-colour-default = Use the default
church-team-colour = Colour of its setlists
space-colour = Colour of your setlists
space-colour-default = Use the default
# { $name } is the team the button is for (said by a screen reader).
church-teams-edit-named = Edit { $name }
church-people-heading = People
church-people-name = Name
church-people-actions = Actions
# After a name, for the person looking at the page
church-people-you = (you)
church-people-no-team = No team
church-people-edit = Edit
# { $name } is the person the button is for (said by a screen reader).
church-people-edit-named = Edit { $name }
church-people-invite = Invite someone
church-people-invited = Invited
# { $date } is a day, such as "9 Dec".
church-people-invite-expires = Expires { $date }
church-people-cancel-invite = Cancel
# { $email } is the address the invitation is for (said by a screen reader).
church-people-cancel-invite-named = Cancel the invitation to { $email }
church-people-save = Save
church-person-remove = Remove from church
church-person-no-teams = The church has no teams yet.
# { $count } is how many people are on a team.
church-teams-count =
    { $count ->
        [one] { $count } person
       *[other] { $count } people
    }
# { $count } is how many teams are archived.
church-teams-archived = Archived teams ({ $count })
church-invite-teams = Teams
church-invite-all-teams = All teams
church-invite-pick-team = Choose at least one team.
church-invite-another = Invite someone else
church-console-writer = Worship leader
church-console-reader = Team member
`
