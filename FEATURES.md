# Feature log

What the Vancouver Events calendar can do, what we decided against, and what's
still to do (TODO, at the top). Newest first in each section. Updated with every change.

## TODO

Features still to add. In progress first, then saved for later.

- [ ] **Accounts for invited friends (in progress, planned 2026-12-05).** Supabase (free plan), sign-in with Google or an emailed link, invite-only (open sign-up off; you invite from the Supabase dashboard). The database and its rules are in `supabase/schema.sql`. Steps:
  - [x] **1. Setup (you, done 2026-12-05):** Supabase project, schema, Google sign-in client, Gmail app password for the sign-in emails (Supabase's own only reach its team), your account made the owner, GitHub secrets `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`. The publishable key is put into the published page by the workflow (agreed: it's made to be public; the rules protect the data).
  - [x] **2. Sign-in and encryption back on** (built 2026-12-05; live once you switch Pages to GitHub Actions and run Collect events): sign-in screen (Google, email link, or the email's code for iPhone home-screen apps); the events file encrypted again (`"encrypt": true`); its password written to Supabase by the nightly collection and fetched after sign-in; **Sign out** in the menu forgets the session, the key and the saved events. The site is published by `.github/workflows/pages.yml`, which adds the publishable key from a secret.
  - [x] **3. Your data in your account** (built 2026-12-05): likes, removals, own events, choices (types, prices, places) and your own fixes are rows in `user_data` and the same on every signed-in device; offline changes wait; the first sign-in on a device adds what was on it (settings: the account's win); a device last used by someone else doesn't pass their data on; signing out saves, then clears the device.
  - [x] **4. Suggestions** (built 2026-12-05; schema run and tried live the same day: removing and changing events for everyone works): signed in, fixes for everyone are suggestions in Supabase; the owner's are approved at once, friends' wait in the **Suggestions** tab (Approve / Reject; friends can take theirs back). Approved fixes show everywhere at once (the collector's rules, copied to `docs/js/shared/`), and the nightly collection saves them in the correction files through the same scripts as the GitHub issues, then marks them saved. Ideas go to the same tab. The GitHub-issue workflow stays for the app without accounts. **Needs `supabase/schema.sql` run again** (two columns and a guard).
  - [ ] **5. Later: social** (friends' likes, "going", shared lists): profiles and per-person rows are there for it.
- [ ] **Guilt & Co**: ask them whether their calendar may be read once a day.
- [ ] **Film festivals in season:** VAFF, the Jewish, Latin American and Mountain film festivals sell through Elevent, whose data service blocks bots, so their own festival pages need a reader each when their programmes are out. DOXA and the Short Film Festival (Eventive) need an API key that isn't ours to use. The Queer Film Festival's robots.txt blocks us.
- [ ] **Your Bandsintown calendar.** Add the `PRIVATE_ICAL_URL` secret (the app's "Venue calendars" line says "Not set up").
- [ ] **Android app (stage 4).** Capacitor app built by GitHub Actions. On hold until the web app is where you want it.
- [ ] **Claude Haiku for flyers.** Read event flyers the free OCR can't (e.g. vancouverislame), and possibly help sort types. Depends on how well the OCR does.
- [ ] **Classifier test set.** Growing from your type fixes (fixtures/type-fixes.json); aim for about 150 real events with the right type before deciding on an AI model.
- [ ] **More sports and outdoors (checked 2026-12-06):** Vancouver Giants (their schedule comes from a stats service whose key sits in the page: not ours to use), Langley Events Centre (Wix site, nothing readable), Grouse / Seymour / Cypress events and Running Room races (no event list a reader could use), Vancouver Canadians, Vancouver FC and Vancouver Rise FC (summer seasons: look again in spring).
- [ ] **Bandsintown alert emails.** Read your own Bandsintown emails from Gmail to add shows by artists you follow.

## Done

### Collecting events (runs every night on GitHub)

| Added | Feature |
|---|---|
| 2026-12-06 | **Pro and university sports.** Canucks home games (the NHL's schedule data), Warriors (the team's schedule page), Goldeneyes plus concerts and shows at the Pacific Coliseum and PNE Forum (the PNE's calendar; the Goldeneyes' one season listing becomes one game each, named by opponent, and its 7 AM typo on Jan 12 is corrected from the schedule table), Whitecaps, BC Lions and stadium shows at BC Place (each event's page), and UBC Thunderbirds and SFU Red Leafs home games (their iCal feeds). On the Dec 6 run, next 90 days: Canucks 20, Warriors 6, PNE 17, BC Place 3 (off-season), UBC 39, SFU 23. Also: BC Place is now known as a venue in Downtown (its name read like a street address), Pacific Coliseum and PNE Forum are in Hastings-Sunrise, and rugby sevens ("SVNS") and lacrosse count as sports. |
| 2026-12-06 | **Outdoor clubs: ACC Vancouver and BCMC** (event guides). ACC through its iCal feed, BCMC through its trip list and trip pages (robots.txt allows both). Only trips near Vancouver: within 200 km by map position, or naming a nearby place or meeting point (St David's, Squamish, Seymour, ...), so the Rockies, Joshua Tree, Peru and Japan are left out. Cancelled trips and volunteer-instructor sign-ups are left out; placeholder times are dropped (dates kept); BCMC's "members only" and meeting point go at the top of the description. A multi-day ski trip is one **trip** shown on each of its days (not "ongoing" or "multiple dates"); courses stay "multiple dates". All sorted as Sports. On the Dec 6 run: ACC 18, BCMC 11 in the next 90 days (the shared Pebble Creek week merges). |
| 2026-12-05 | **Fixes approved in the app are saved** in corrections.json, areas.json and removals.json at the start of each collection (`scripts/save-suggestions.mjs`, through the same scripts the GitHub issues used, with the same checks); each suggestion is marked saved with what the script said. |
| 2026-12-05 | **Encryption back on** (`"encrypt": true`), and each collection puts the password in Supabase for signed-in friends (which also keeps the free project awake). The website is now published by its own workflow (`pages.yml`) after every push, collection and saved fix. |
| 2026-12-05 | **This Week in Van clean-up** (checked on the Dec 5 collection): a name read from a slide with one letter wrong ("Concord Christnas") still merges with the venue's own listing (only for text read from pictures; on all 2,320 events this merged that one pair and nothing else); marks after venue names are dropped ("The Waldorf++", "Wise Hall,+"); OCR noise before category headings is dropped ("5, TRIVIA/GAMES", "2FILM/MOVIE"); and a featured slide's paragraph replaces "Listed by @thisweekinvan under…" when the two merge. Past events keep the version they had (Buds and Suds, Dec 2, still shows no time). |
| 2026-12-03 | **This Week in Van: featured slides.** The "events that'll brighten your week" slides (one event each) become events with the venue, a description and, when the slide gives it on the same line as the date, the time (2 of 10 so far). "DEC 4 & 5" is one event a day. |
| 2026-12-03 | **This Week in Van: a heading with the wrong weekday** ("FRIDAY, DEC 5", a Saturday) is no longer dropped: its events go on the date other sources confirm (at least 3 matches and twice as many as the other date), or are left out if that isn't clear. Dec 5: 27 events, 7 confirmed. |
| 2026-12-03 | **Addresses for venues named without one** (This Week in Van, Instagram), taken from another listing at the same venue when all of them agree on the building: about 90 events, which also gives them a map link and a neighbourhood. |
| 2026-12-03 | **"Ongoing" is only for drop-in runs:** festivals, fairs, markets, exhibitions, light shows, rinks. A theatre run, a concert residency or a competition is listed under "Multiple dates – see link" instead (15 moved: 42nd Street, Elf, Jack and the Beanstalk…). |
| 2026-12-03 | **Area fixes for every device:** "Wrong area?" → "Save and send fix" opens a GitHub issue ("Area fix: …"); the workflow saves it in `areas.json` and the collector publishes it. |
| 2026-11-30 | **Likes on Showpass events last.** Showpass's own id for a listing changes on every request, so about 315 events got a new id with each collection and lost their likes, removals and type changes on this device. They now use its permanent number; the app re-attaches likes when exactly one event fits. |
| 2026-11-30 | **MakerLabs (104) and Baaad Anna's (36)** through Google's official Calendar API: woodworking, laser cutting, ceramics, sewing, knitting, weaving. "Register Here" in an entry becomes the event's link. |
| 2026-11-30 | **A site that fails for a night keeps its events,** instead of all of them disappearing until it works again. |
| 2026-11-30 | **Separate showings stay separate.** One website listing a name at several times that day (three CYO concerts) is several shows, not one with three cards. A post without a time no longer joins two showings. |
| 2026-11-30 | **Weekly brewery trivia** included from the BC Ale Trail. |
| 2026-11-30 | **Arts, workshops and food.** New: Roundhouse (33), Evergreen Cultural Centre (115: ceramics, life drawing, family workshops), The Dirty Apron (56 cooking classes), Vancouver Farmers Markets (26 market days), and event guides: BC Ale Trail (paint nights, wreath and cookie workshops, weekly trivia, live music, holiday markets), Discover Surrey, Granville Island, Visit Richmond. Ten new web searches for pottery, printmaking, cooking classes, supper clubs, tastings and the like. |
| 2026-11-30 | **Web search keeps what it finds.** Each run searches part of the list, and used to replace the previous finds (142 events fell to 5). Upcoming finds now stay for two weeks, or until their page is read again. |
| 2026-11-30 | **Sorting:** comic-making is art, not comedy; gingerbread, cookie and wreath making are workshops; "MRKT" is a market; recycling days are "Other"; candlelight concerts are concerts. |
| 2026-11-30 | **Account types for Instagram.** Vantek events are always club nights. vanravecommunity's count strongly towards club night (`accountTypes` in config.json). Fun runs ("The Big Elf Run") are sports, and case competitions and hackathons are "Other". All 7 saved type fixes are now sorted right by the rules on their own. |
| 2026-11-30 | **Better sorting when only the description says what it is** (from your first 5 type fixes, all web-search listings). When neither the title nor the source gives a type, description words count double ("improv comedians", "panto", "musical"). "Rave reviews" no longer means a rave, and the title exceptions ("capital markets", "world tour") apply to descriptions too. All 5 fixes are now sorted right by the rules on their own, and 188 events moved out of "Other" with no already-typed event changed. |
| 2026-11-30 | **Outside ticket links named correctly.** A Showpass listing whose tickets are sold elsewhere is labelled with that site ("Eventbrite", "riotheatretickets.ca") instead of "Showpass". |
| 2026-11-30 | **Generic names don't merge events.** "Term 1 Classes" (UBC Latin Dance) is no longer merged with "UBC Taekwondo Term 1 Classes": titles need a shared word that isn't generic. |
| 2026-11-30 | **Duplicates: addresses and conflicting times.** A street address counts as the venue (Showpass listed The Bad Plus at "3123 West Broadway", the Hollywood). When two sources each list a show once that day at the same venue under the same name, it's one show even if their times disagree, and the event notes the other time. If Showpass flags its time as set in another time zone, the venue's own time is used (Sugar Sammy: 8 pm, not 6 pm). Times in titles ("5PM |") are ignored, so a 5 pm and an 8 pm show stay separate. |
| 2026-11-30 | **More duplicates caught** (from the first unencrypted run). Olivia Rodrigo (Showpass and a concert site), Lord Huron, and Pyramido (Instagram gave no venue but the same 10 pm start). Two bars' weekly karaoke nights and two clubs' "Saturdays" are no longer mixed up. The sorter ignores "@ Venue" in titles. |
| 2026-11-29 | **Stronger duplicate check, and the best listing leads.** Two listings on the same day at the same place and about the same time are merged when one's name is inside the other's, ignoring the venue's name and dates in titles ("Pyramido" and "PYRAMIDO AT AURA NIGHTCLUB (Dec 4)"). The merged event takes its title, type, time and first link from the best source: Showpass, then venue and ticket sites, then the City, calendars, web search, and Instagram last. |
| 2026-11-29 | **The Cinematheque.** Every screening (about 80 through January) with director, year and running time. Rio and Hollywood screenings now come from the venues' own movie listings, and their other events are sorted as usual. Door times are written in lowercase everywhere ("8 pm · doors 7 pm"). |
| 2026-11-29 | **VIFF.** Every showing at the VIFF Centre (about 115 over the next 10 weeks), with running times. It will also pick up the festival in the fall. |
| 2026-11-29 | **Venue websites: Rickshaw Theatre, Rio Theatre, Vancouver Civic Theatres** (Orpheum, Queen Elizabeth Theatre, Playhouse, ANNEX). About 200 more events with start and door times. Broadway runs are split into each performance. |
| 2026-11-29 | **Film / movies type.** Screenings at the Rio, Hollywood and Orpheum and on This Week in Van, film festivals, "double feature" and the like. New types switch on automatically on devices that had already chosen their types. |
| 2026-11-29 | **Venue closures left out** ("Happy Holidays! (We're Closed.)"). Comedians named in descriptions mean comedy, and "live music" means a concert. At music venues, "… Tour" is a band's tour. |
| 2026-11-29 | **Venue websites: Fox Cabaret, The Cobalt, Malkin Bowl** (Squarespace sites, about 45 events; The Cobalt hadn't posted December yet). |
| 2026-11-29 | **Better sorting of gigs and comedy.** "Timbre Concerts presents…" or "MRG LIVE presents…" means a concert when the title is just a name. "Just For Laughs" and improv mean comedy. "80s vs 90s Night" is a dance night, not sports. |
| 2026-11-29 | **Venue websites: Vogue Theatre, Biltmore Cabaret, Hollywood Theatre.** About 130 shows read straight from the venues' own listings, with start times (Hollywood: door times, marked as such). The refresh panel shows a count per venue. Vogue and Biltmore come from the list their sites load from AdmitONE (their ticket seller). AdmitONE's terms have no rule about bots, only a general line against "harvesting of information". We read one list per venue a day, like the venue's own page does. |
| 2026-11-29 | **Band tours sorted as concerts,** not guided tours ("headline tour 2027", "North America Tour"). |
| 2026-11-29 | **Past events stay for 30 days.** Events used to vanish once they'd happened. Now each day's events stay on the calendar for a month (`daysBehind` in config.json). The past fills in day by day from Nov 29, when collection started. |
| 2026-11-29 | **More venue Instagram accounts:** the.pearl.vancouver, redgateartssociety, greenautomusic. |
| 2026-11-29 | **Unclear Instagram posts linked to listed events.** When a post clearly names an event that's already on the calendar, the post's link is added to that event. |
| 2026-11-29 | **This Week in Van slides read with free OCR.** The text in its weekly listing images is read and turned into events. |
| 2026-11-29 | **Web search (Tavily).** Up to 15 searches a day find event pages and read their event data. It respects robots.txt and skips sites that forbid bots. |
| 2026-11-29 | **Instagram (official API).** Reads the event accounts listed in config.json. Posts without a clear date go to a "Check post for details" list. The access token renews itself weekly. |
| 2026-11-29 | **Venue calendars and your private Bandsintown calendar.** Reads iCal feeds. Waiting on the `PRIVATE_ICAL_URL` secret. |
| 2026-11-29 | **Showpass series split into separate dates.** Memberships, passes, fees and other non-events are left out. |
| 2026-11-29 | **Types reviewed against real data.** Tours and food & drink were added, and one stray word in a description can no longer decide an event's type. |
| 2026-11-29 | **Honest times.** Years are shown, multi-day and overnight events are shown properly, and "Time not listed" appears instead of a guess. Each source gets one link. |
| 2026-11-29 | **Showpass, City of Vancouver, duplicate merging, automatic types.** The starting point. |

### The app (website)

| Added | Feature |
|---|---|
| 2026-12-06 | **Two sports types: Fitness / Outdoors and Sports Games.** "Fitness / Outdoors" (the old Sports / Fitness, same choice and fixes) is for things you take part in: classes, drop-ins, runs, club trips, hikes, ski tours. The new "Sports Games" (red, ball icon) is for matches you watch: the Canucks, Warriors, Goldeneyes, Whitecaps and Lions, university games, junior hockey ("FLAMES @ STEELERS"), "home game … vs …", viewing parties, wrestling and fight nights. It starts switched on, like any new type. A sport's name alone ("Drop-in Volleyball") is playing it; "vs" or a team makes it a game. |
| 2026-12-05 | **Theme: Automatic, Light or Dark** (menu → Types, in its own section under "Only show events I liked"). Automatic follows the phone, as before; the choice applies before the page draws (no flash), sets the phone's status bar colour, and follows your account. |
| 2026-12-05 | **Fixes for everyone without GitHub** (signed in): your "Save for everyone" / "Remove for everyone" apply on every device at once; friends' "suggest for everyone" go to your **Suggestions** tab (with a count) to approve or reject; ideas too. Approved fixes are saved for good by the nightly collection. |
| 2026-12-05 | **Your likes, removals, fixes, own events and choices follow you** to every device where you're signed in (kept in your account; saved a moment after each change, or when back online). The menu says whether your changes are saved. The first sign-in on a phone adds what was already on it; a new device gets your saved choices instead of asking for types. **Sign out** saves first, then clears your data from that device. |
| 2026-12-05 | **Sign-in for invited friends** (Supabase): Google, an email link, or the code from the same email (for an iPhone home-screen app). Only invited addresses get in; others are told plainly. After sign-in the events file's password comes from Supabase, so nobody types it. The menu says who is signed in, with **Sign out**. Without the sign-in settings the app keeps its password screen. |
| 2026-12-05 | **Privacy page** (`privacy.html`): what is stored, who sees it, how to have it deleted. Linked from the sign-in screen and Google's consent screen. |
| 2026-12-05 | **Price is a slider** with two ends and a marked stop for each band (Free, $10, $25, $50, $100, $100+), the choice in words with its number of events ("Free – $50 · 596 events"), a tick for "no price listed", and **Any price**. Replaces the price ticks (and their Select all / Clear). |
| 2026-12-05 | **Pressed colour on a tap:** buttons and events show the hover colour while a finger is on them (at least briefly, so a quick tap is seen), and lose it when it lifts or the touch becomes a scroll. |
| 2026-12-05 | **Menu ticks apply straight away** (types, price, location, "only liked", Select all / Clear); **Done** and ✕ just close the menu. |
| 2026-12-05 | **No stuck highlight after a tap on a phone:** hover colours only apply on devices with a mouse. |
| 2026-12-05 | **Location tab order: Filter, Venues, Neighbourhoods** (opens on Filter). Briefly Neighbourhoods first; changed back. |
| 2026-12-05 | **Location → Filter lists only places with upcoming events** (of the types and prices chosen; ticked ones stay to untick), in three foldable groups: Vancouver, Around Vancouver, and Venues (every venue, with a search). |
| 2026-12-04 | **Menu tabs: Types, Price, Location**, then Liked, My events, Removed, Fixed. **Price** has Select all and Clear. **Location** has Filter (the area and venue ticks), Venues and Neighbourhoods; the bar's **Change** opens its Filter. |
| 2026-12-04 | **Area and venue filter**: menu → Types → **Where**: tick any areas (with counts), and venues added from the Venues tab ("Add to the calendar filter"). The calendar shows events in any of them, remembered on this device; the bar above the calendar has **Change** and **Show all**. Replaces the one-place "Show only this on the calendar". |
| 2026-12-04 | **Ongoing starts folded** every time the app opens, like Multiple dates and Check post for details. |
| 2026-12-03 | **Area on every event**, with **Wrong area?**: pick the right one (for every event at that venue). Save on this device, or send it to GitHub for every device. |
| 2026-12-03 | **Price filter** in the menu's Types tab: Free, $10 or less, $10–25, $25–50, $50–100, over $100, not listed (the cheapest ticket; "free" in the name or "admission is free" counts as free). |
| 2026-12-03 | **Suggest a feature or change** in the menu: opens a GitHub issue titled "Idea: …" with your text (nothing reads it automatically). |
| 2026-12-03 | **Back from an event to its "+N" list** returns to where you had scrolled. |
| 2026-12-03 | **The all-day row starts folded** every time the app opens (it no longer remembers being opened). |
| 2026-11-30 | **Month view on a phone:** tapping a day of the previous or next month turns to that month with the day picked. The "Also ongoing: …" line under the day's list is gone (they're in the Ongoing strip). |
| 2026-11-30 | **Venues and Areas tabs** in the menu. Venues with 5 or more upcoming events first, a search, and the rest folded; areas are the City's 22 official neighbourhoods (a few borders moved to match everyday use: the Rio is Commercial Drive) plus Stanley Park, UBC and the surrounding cities. Open one to see its events, or show only it on the calendar. An event with no location of its own gets its neighbourhood from another listing at the same venue or a short hand-written list (docs/js/places.js); about 110 of 1,795 stay "Not known". |
| 2026-11-30 | **Trivia / Games is its own type** (trivia, quizzes, bingo, board games, poker, chess). Karaoke stays in Other; "Comedy Bingo" stays comedy. |
| 2026-11-30 | **Type names in title case** ("Rave / Club Night"). |
| 2026-12-01 | **Remove events** (replaces Hide). Choose this event, every date of it, or a whole venue, and why: not interested, duplicate, wrong info, doesn't exist or cancelled, not an event, something else. Remove it on this device, or send it to GitHub to remove it on every device. For errors the reply says where the event came from and, for a duplicate, what it copies and why they weren't merged; the mistake is kept for fixing (`node scripts/check-removals.mjs`). Menu → Removed brings things back. Removing a duplicate never removes the good copy, and an event with wrong info comes back once the site corrects it. |
| 2026-12-01 | **All-day row folds.** The first 3 (2 per day in a phone's week view, liked ones first) and "+N more"; tapping that or the "All day" label opens the whole row. Remembered on the device. |
| 2026-11-30 | **Swipes show the next page,** like Google Calendar. The next or previous month, week or day is drawn beside the current one and both move with your finger. Let go past 40% of the width, or flick, and it turns; otherwise both spring back. In week and day views the hours of both pages line up, and nothing jumps on release. The arrows use the same slide. |
| 2026-11-30 | **All-day row clearly separate from the hours.** The first hour is labelled (an event at 7 am no longer looks like a fourth all-day event), with a gap below the all-day row and a shaded background for it. |
| 2026-11-30 | **Motion between months, weeks and days.** Next and previous slide in from the side you're going to. A swipe drags the calendar with your finger, then the next one slides in, or springs back if the swipe was short. Switching Month / Week / Day zooms a little. Off when the phone asks for reduced motion. |
| 2026-11-30 | **Several ticket listings for one event.** When more than one ticket page sells the same event (Showpass, a venue's own site, a ticket seller), it stays one event on the calendar. Its details have a swipeable "N ticket listings" section, each card with that page's name, time, price, a short description and its own tickets button. Mentions like Instagram posts or listing sites stay as plain "Also listed on" links. This also merges one outing sold under several names: five Showpass pages for the same 8 pm Christmas cruise on the Burrard Queen. |
| 2026-11-30 | **"Arts workshop / art crawl" renamed "Art / workshops".** |
| 2026-11-30 | **Type fixes explain themselves.** When you send "Wrong type", the reply on the GitHub issue says why the event was sorted that way (points per type and the words or categories behind them, and how far short the right type was). The event is saved as a test case, and the tests report how many past fixes the rules now get right on their own (`node scripts/check-fixes.mjs` lists the rest). |
| 2026-11-29 | **Door times shown.** "8 pm · doors 7 pm", or "doors 7 pm" when that's the only time. From the venues (Vogue, Biltmore, Hollywood) and from descriptions that say "Doors 7pm". Also added to Google Calendar exports. |
| 2026-11-29 | **Back arrow in "+N more" lists.** An event opened from a "+N more" list has a back arrow to that list. |
| 2026-11-29 | **Google Calendar.** Add any event to Google Calendar, export your events as a calendar file, and import a calendar file into My events. |
| 2026-11-29 | **Full descriptions with "See more".** |
| 2026-11-29 | **Password protection.** The data is encrypted with the `DATA_PASSWORD` secret. *Turned off for now* (`"encrypt": false`) to make troubleshooting easier; to be switched back on before the Android app. |
| 2026-11-29 | **Menu with your lists** (Types, Liked, My events, Hidden, Fixed) and **vertical zoom** in week and day views. |
| 2026-11-29 | **Like, hide and correct events.** A "wrong type" fix is sent as a GitHub issue and applied automatically. |
| 2026-11-29 | **Centred, larger date in the top bar.** |
| 2026-11-29 | **Calendar app:** month, week, day and list views, filters, dark mode, installable on a phone (PWA). |

## Tried and removed

| When | What | Why |
|---|---|---|
| 2026-12-06 | Rogers Arena's own calendar (Canucks, Warriors and its concerts) | Its site turns away automated readers (403), so the Canucks and Warriors come from the NHL and the team instead; its concerts mostly sell through Ticketmaster, which stays off. |
| 2026-11-29 | "Possible match" links on unclear Instagram posts, and web searches for them | The matches were mostly wrong, and 5 searches found nothing certain. Web search for posts can be turned back on with `postSearchesPerDay` in config.json. |

## Decided against (for now)

| What | Why |
|---|---|
| opendata.vancouver.ca and the B.C. address geocoder | The data site's robots.txt disallows its API (one copy of the neighbourhood map, open licence, was fetched once; the collector never uses it). The geocoder seems to need a key and its reuse terms are unclear. |
| Resident Advisor, Bandsintown website, Eventbrite, Instagram website, Meetup | Their terms or robots.txt forbid bots. Meetup's API needs a paid Pro plan. |
| Ticketmaster, SeatGeek | Kept off by choice. |
| Commodore Ballroom, Rogers Arena, Thunderbird Arena | Their websites block bots (robots.txt or refused requests). |
| Wines of BC, Opus Art Supplies, Collage Collage, Blim, Marquis Wines, South Granville | Their terms forbid bots or scraping. |
| Tourism Burnaby | Only one (mall) event in readable form. |
| West End Community Centre | Readable, but almost all are term-long children's classes and private lessons. |
| Granville Island | Refuses requests from GitHub's servers (tried twice). Roundhouse did once, then worked. |
| Cineplex | Its robots.txt allows only named search engines and blocks everyone else. |
| Guilt & Co | Their Tockify calendar feed is blocked by Tockify's robots.txt. Skipped for now. |
| Take Your Time Back | Closed in March 2026. |
| Rewriting old data in the repository's history | Not needed for now. |
| A public calendar subscription feed | Wouldn't help with RA or Bandsintown. |
