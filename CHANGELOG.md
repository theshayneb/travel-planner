# Changelog

## 0.8.1

- Every place found (in Add activity and under the map) has a **Reviews** button that opens it in Google Maps, to see
  its stars and reviews before adding it. Tapping the rest of the row still picks it.

## 0.8.0

- **Find a place to add.** Add activity now starts with a box: paste what Google Maps' **Share → Copy** gives you
  (short maps.app.goo.gl links too), or type a name like "ice cream". Matches are listed best first with their
  distance from the trip. Picking one fills in the form (category, address, Geolink, website, phone, hours) and
  tints what it filled; **Save** creates the place's note from your template, linked to the trip, and its pin shows on
  the map. No date puts it in Ideas. **Type it in myself** gives the plain form.
- If you already have a note for that place (same name, nearby), it's linked to the trip instead and only its missing
  details are filled in.
- **Tap the trip map** on a spot that isn't a pin to see the places there, pick one for the same filled-in form, or add
  **Just this spot**. **Search this area** searches what's on screen. A drag still moves the map.
- Places come from Foursquare with the key already saved in Better Calendars, or one set under Settings → Map →
  Foursquare key. With no key, OpenStreetMap is searched (unless look-up is turned off).

## 0.7.3

- Zoom the trip map: **+** / **−** buttons, a button to show all places again, and Ctrl (⌘ on Mac) + mouse wheel or
  trackpad pinch to zoom around the pointer. A plain wheel still scrolls the note.
- Drag the map to move it. On touch screens one finger scrolls the page as before until the map is zoomed in.

## 0.7.2

- Sharper trip map: the planner measures how big the map is on screen (and the screen's pixel density) and fetches
  more detailed tiles to match, instead of stretching small ones.
- Map markers show their category's icon on the category colour, like the cards.
- The **Map tiles** setting has its own **Map** section in settings.

## 0.7.1

- The trip map uses OpenStreetMap's own tiles, with no API key. CARTO's maps now require a key and showed
  "API key required" across the map. The planner fetches the tiles itself, identifying the plugin as OpenStreetMap
  asks, and darkens them in dark themes.
- New setting **Map tiles** (Settings → Weather) for another provider's tile address, with {z}, {x} and {y}.

## 0.7.0

- **Trip map.** A `travel-planner` block with `map` shows a small map of every place on the trip that has coordinates
  (`Geolink` on linked notes and visits, coordinates on activities), zoomed to fit them all. Markers use their
  category's colour; tapping one opens its note, or the maps app for an activity without a note. Works with `trip:`
  (including `trip: next`). Tiles are CARTO's free OpenStreetMap maps with no API key, light or dark to match the
  theme; they need a connection.

## 0.6.8

- The Trip note's planner data block is hidden in Reading view and Live Preview (no more "Travel planner data: 1 entry"
  line). It's still in the note, where it syncs, and Source mode shows it. If it's ever damaged, the error still shows.

## 0.6.7

- An event note added to a trip now shows on its own **Date**, under **Confirmed** (or **Past**), instead of under
  **Ideas**. Before, an event added without a date in the add form was kept as an idea even when its note had a date.
  A date you give the activity itself still wins. Places added without a date stay ideas, as before.

## 0.6.6

- **Add activity to this trip** now works from any note, so Meta Bind buttons that run it work wherever they are, and
  it's always in the command palette. With a trip open it adds to that trip, as before. Elsewhere it uses the trip the
  note links to, if it links to just one, and otherwise asks which trip (the current or next trip is listed first).

## 0.6.5

- The **Outfits** tab shows again alongside the outfits in each day. Before, showing outfits in each day always hid the
  tab. The two settings are now separate, so you can have either, both or neither.
- The setting "Outfit under each day" is now called **Outfit in each day**, since that's where it shows.

## 0.6.4

- The settings page has the same layout as the owner's other plugins: every heading folds, each device remembers which
  ones you've folded, and **Expand all** and **Collapse all** are at the top. Nothing you've set changes.
- Outfits, Weather and New notes each have their own part, with rarely needed settings under **More**. The tags that mark
  trips, places and events, and most property names, are under **Advanced**.

## 0.6.3

- The trip header (an embedded planner with `full`, and the full-screen view) has no **Open trip note** button any
  more: tap the trip's name or dates to open its note. The name drops a trailing date in parentheses, like other names.

## 0.6.2

- Deleting a note that a trip has a visit to now removes that visit from the trip. Each device waits 30 seconds first
  and checks the note is still gone, so a rename that Sync delivers as delete + new file, or a note restored from the
  trash, keeps its visit. Trips another device already cleaned up are left alone.
- A visit whose note is already gone shows a short message with a **Remove from trip** button instead of the long error.
- Names ending in a year and month in parentheses, like "(2026-12)", drop that ending too.

## 0.6.1

- Today's events stand out in the dashboard's alert pink (#E07A9E): outline, left edge, a light pink wash and the time.
  Only notes tagged `event` (and Show/Event activities added in the planner) dated today; food, sights and other places
  are unchanged. The colour is the `--htp-today-event` CSS variable, so a snippet can change it.

## 0.6.0

- **Visits.** Place notes can keep a `Visits` list (`- 2026-11-28 17:42`) across trips. A place linked to a trip shows
  on every trip day that matches its planned `Date` or one of its visits, at that time. Visiting twice on one trip gives
  two cards; a planned date and a visit on the same day give one, at the visit's time. The property name is a setting.
- A place whose dates all fall outside the trip (for example from an earlier trip to the same city) now shows in Ideas
  instead of in Past on its old date. Events are unchanged and still use their `Date`.

## 0.5.3

- On phones (and other narrow panes), each card's buttons are replaced by one **⋯** beside its name, opening
  Obsidian's menu with the same actions (Open note, Schedule, Edit, Convert to note, Delete / Remove from trip). Cards
  no longer need a row of buttons, so they're much shorter. Wider panes keep the buttons.
- Tapping a card's name opens its note, when it has one.

## 0.5.2

- Tapping an outfit's photo in the itinerary opens the outfit's note again. Image viewers (core or plugins) were
  catching the tap and showing the picture instead; the photo now hands taps to the plugin.
- The outfit's name shows under its photo as a link to its note (without a trailing date in parentheses). The
  "+ name" links and accessory icons open their notes the same way.

## 0.5.1

Safer with Obsidian Sync across devices that sync at different times.

- Settings: changing a setting saves only that setting, on top of the `data.json` currently on disk, instead of the
  whole copy loaded at startup. A phone or tablet with an old copy no longer sends stale values for settings it didn't
  touch (including other property names). When Sync brings new settings, the plugin reloads them
  (`onExternalSettingsChange`).
- Renamed notes: when a note used by a visit is renamed or moved, each device waits a few seconds for Sync to deliver
  the trip notes, re-reads them from disk and only updates a trip that still refers to the old path. A trip another
  device already updated is left untouched, and a note deleted meanwhile is skipped.

## 0.5.0

- Embed a trip's planner in any note. In a `travel-planner` block, `trip: [[Trip]]` picks the trip (`trip: next` follows
  the trip under way or coming up next), and `full` shows the full-screen layout with the trip's title, dates and an
  **Open trip note** button.
- **Add activity to this trip** and **Open full-screen planner** work in notes with an embedded planner too, using that
  planner's trip.

## 0.4.2

- The day's outfit sits inside its first card, on the right next to the card's buttons, instead of in a separate card
  under the day. On phones it is a little smaller and the card's buttons move to a row at the bottom.

## 0.4.1

- Weather reads top to bottom: the sky icon, ↑ high, ↓ low, and a raindrop with the chance of rain (left out when rain
  is unlikely). On phones the same lines sit under the time.

## 0.4.0

- **Outfit under each day.** After each day's plans, a card in the outfit strip's style: photo, more outfits as
  "+ name", and icons for make-up, lockets, watch bands and manicures, found through their `Dates` links to daily notes.
  Coming days without an outfit show "+ pick". The separate Outfits tab is left out while this is on (setting).
- **Weather.** With a `Location` property on the Trip note (a city or coordinates), each day's first card shows the
  forecast beside its time: icon, high/low and chance of rain. From Open-Meteo, cached for three hours, never written
  to notes. On phones it sits under the time. Fahrenheit or Celsius in settings.
- Settings for the outfit tag, the icons (tag | type | icon lines), the `Location`, `Dates` and `Sub_Type` property
  names, weather on/off and the temperature unit.

## 0.3.5

- Removed the full-screen arrow button from planners in notes, and the **Add activity** button from the full-screen view.
  Both are commands (`hybrid-travel-planner:open-planner`, `hybrid-travel-planner:add-activity`) for your own Meta Bind
  buttons; **Add activity to this trip** also works while the full-screen view is open. Each day's **+** stays.

## 0.3.4

- The full-screen planner always opens on **Confirmed**. Before, it could open on Past, because each single-tab block in
  the Trip note recorded its tab and the last one drawn won.
- Only a tab you click is remembered, and only for that planner block.

## 0.3.3

- The planner in Trip notes no longer has its own **Add activity** button. Use the command
  **Add activity to this trip** (`hybrid-travel-planner:add-activity`), for example from a Meta Bind button placed
  anywhere; the README has a ready-made one. The full-screen view keeps its button, and each day's **+** stays.
- The command opens the full form (trip days, note search, look up) even before the planner has been drawn.

## 0.3.2

- Card buttons (open note, schedule, edit, convert, delete) sit in the card's top-right corner. Cards without Map or
  Website links no longer end with an empty strip.

## 0.3.1

- **Look up** button in the add/edit form. It searches OpenStreetMap for the name (plus the address, if typed) and shows
  each match with exactly what it would fill in. **Yes, use this** fills only empty fields; **No** discards the results.
  It only runs when tapped and can be turned off in settings.
- New **Phone** field, with a **Call** link on the card and a `Phone` property when converting to a note.

## 0.3.0

- Add activity form, modelled on Cool Trip's:
  - Typing a name searches your Place/Event notes and lists matches in a dropdown (any word order; accents and
    apostrophes ignored). Picking one adds that note to the trip instead of a duplicate entry; **Change** goes back.
  - Categories are buttons with icons at the top instead of a dropdown.
  - **Day** lists the trip's days, plus "No date (idea)" and "Another date…".
- The separate "Use an existing note" button is gone; the name search replaces it.

## 0.2.8

- The Add activity button sits at the top right, next to the full-screen button.

## 0.2.7

- Smaller text on the cards: names and times one size down, details, notes and links one more, with smaller icons.

## 0.2.6

- Linked notes show without the date in parentheses at the end of their name: "JFK to RNO (2026-11-22)" shows as
  "JFK to RNO", since the card already shows the date. Only what's displayed changes; notes aren't renamed. Other
  parentheses, like "Route (66)", are kept.

## 0.2.5

- Renamed to **Travel Planner**. The plugin ID stays `hybrid-travel-planner`, so the update installs over the
  existing plugin and keeps its settings.

## 0.2.4

- Categories are now your travel tags: food, sight, museum, outdoors, activity, tour, shopping and accomodations
  (hotels and flights), plus show, event and other place. Converting a quick entry tags the new note the same way.
- Existing notes use whichever of their tags names a category, even when it isn't the first tag.
- Older names still work: restaurant, bar and café count as food; hotel, flight and transport as accomodations; shop as
  shopping; park as outdoors; attraction as activity.
- Colours: activity and tour use your accent colour like events; shopping is pink; accomodations blue.

## 0.2.3

- Events and shows use your Obsidian accent colour instead of purple.

## 0.2.2

- Confirmed and Past only list days that have something planned.
- Smaller weekday and date headings.
- Removed the extra note icon next to the category label; the open-note button stays.

## 0.2.1

- New command **Use the planner in this note's plans tabs**: in the Trip template (or any trip), replaces the
  `TripEvents`, `TripIdeas` and `TripEventsPast` base embeds inside the Meta Bind tabs with planner blocks, keeping their
  callout depth. The Outfits embed and all other lines stay as they are, and it's a single undoable edit.
- Single-tab planner blocks have a full-screen button too.
- Clicking planner buttons inside a callout in Live Preview no longer risks switching the callout to its source.

## 0.2.0

First version published to GitHub. It builds on the 0.1.0 scaffold.

- Planner inside Trip notes (`travel-planner` code block, all tabs or one per Meta Bind tab) and a full-screen view that
  restores itself after restarting Obsidian.
- Confirmed / Ideas / Outfits / Past. Days are grouped with timed entries first, then "Any time". Empty upcoming trip days
  are listed. Today's activities move to Past at midnight.
- Category-specific add/edit form (restaurant, bar, café, sight, museum, attraction, park, shop, show, event, hotel,
  flight, transport, other), with **Save to ideas**.
- Linked Place/Event notes found the way `Embeds.base` finds them (any link to the Trip), read with the vault's property
  names, images and ratings.
- **Use an existing note** (visits with their own date and time, several per note), **Schedule** for linked notes with no date,
  **Convert to note**, edit and delete.
- Map / menu / website / ticket links. Maps can open in Google, Apple or the device's maps app.
- Storage moved to a single `travel-planner-data` block, with validation, sync-conflict detection, preserved unknown
  fields, CRLF support, and updates when a referenced note is renamed.
- Settings for tags, folders, property names, maps, the outfits embed and converted notes.
- Unit tests, Obsidian ESLint rules, CI and a tag-driven release workflow for BRAT.

## 0.1.0

Initial scaffold (not published).
