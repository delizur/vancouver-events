# Vancouver Events — stage 5: more sources

A personal calendar of events around Vancouver. Events are collected from
several sources once a day, sorted by type, merged when two sources list the
same thing, and shown in an installable web app:
**https://delizur.github.io/vancouver-events/**

## What works now

- **Calendar:** month, week and day views. Timed events sit at their times;
  events with no listed time are in the "All day" row. On a phone, the month
  view shows type icons; tap a day to list its events below. Busy evenings
  show a "+N more" block you can tap.
- **Ongoing** (open every day for weeks, e.g. the Christmas Market) is a
  separate strip, hidden on days where the same thing is also listed as a
  single date. **Multiple dates – see link** collects series whose individual
  dates aren't published (e.g. Candlelight concerts).
- **Event details:** tap any event for its date and time, venue (with a map
  link), price, type, status (postponed, sold out) and a link to every source.
- **Types:** rave / club night, concert / live music, market / craft fair, art /
  workshops, festival / community, comedy / theatre, film / movies, sports /
  fitness, tours / food & drink, trivia / games, other. The app asks which you want the first time; the filter
  button changes it.
- **Location** (in the menu): **Venues** and **Neighbourhoods** list upcoming
  events by venue (the busy ones first, with a search) or by neighbourhood.
  **Filter** has ticks for the areas (Vancouver, Around Vancouver) and venues
  (with a search) that have upcoming events, in foldable groups; **Add to the
  calendar filter** under Venues ticks one too. The calendar then shows only
  events there until you tap **Show all**. Each event shows its area;
  **Wrong area?** corrects it on this device or, through a GitHub issue
  ("Area fix: …", saved in `areas.json`), on every device.
- **Price** (in the menu): a slider with two ends and a stop at Free, $10, $25,
  $50, $100 and $100+ (the cheapest ticket), and a tick for events with no
  price listed.
- **Suggest a feature or change** (menu): opens a GitHub issue "Idea: …".
- **Curate:** on any event, **♥ Like** it, **Remove…** it (just this event,
  every date of it, or everything at that venue), or say it has the **wrong
  type**. Events similar to ones you liked (same series or venue) get a ✦.
  The filter button has "only show liked", your removed list (to undo), and
  backup / restore. Likes stay on your phone; removals do too unless you send them to GitHub.
- **Type fixes for everyone:** "Wrong type? → Save and send fix" opens a
  pre-filled GitHub issue; tap **Submit new issue**. A small workflow adds it
  to `corrections.json` (only issues you open are used), fixes today's events
  and closes the issue. The collector applies these fixes every day.
  Before closing, it replies on the issue with **why** the event was sorted
  that way (the points each type got, and from which words or source
  categories), and saves the event as a test case in
  `fixtures/type-fixes.json`. `node scripts/check-fixes.mjs` (and the tests)
  report how many past fixes the sorting rules now get right on their own;
  the rules themselves are only changed by hand, checked against all of them.
- **Remove events:** "Remove…" takes an event, every date of it, or a whole
  venue off this device, or (with **send to GitHub**) an event off every
  device, with a reason. It works like type fixes: a pre-filled issue, saved
  in `removals.json`, with a reply. For errors the reply says where the event
  came from and, for duplicates, why the two weren't merged;
  `node scripts/check-removals.mjs` lists them by reason. **Menu → Removed**
  undoes either kind.
- **Refresh:** the refresh button loads the latest events and shows when each
  source last updated, with a link to run a fresh collection on GitHub.
- **Add to my calendar:** the + button adds your own events (saved on this
  phone only, always shown whatever types you picked). Sharing a link to the
  app from another app fills in the name and link; you add the date.
- **Times** are always Vancouver time, whatever time zone your phone is in. If
  a source doesn't publish a time, the event says "Time not listed"; times are
  never guessed. If a listing was set up in another time zone, the event says
  so.
- **Works offline** with the last events it loaded. Light and dark mode follow
  your phone.
- **Sources:**
  - **Showpass** (repeating series split into their dates) and the **City of
    Vancouver** calendar.
  - **Web search** (Tavily): 15 searches a day, rotating through the list in
    `config.json`. Only pages with proper event data and a real date are
    used, only in Metro Vancouver, and never on sites whose terms forbid bots
    (Resident Advisor, Bandsintown, Eventbrite, Instagram, Facebook...).
  - **Instagram** (official API): recent posts of the accounts in
    `config.json`. A post goes on the calendar only when its caption clearly
    gives a date; other recent posts are listed under **Check post for
    details**.
  - **Venue calendars**: any iCal feeds you add to `config.json`, plus
    Bandsintown events from your own calendar (see below).
  - Ticketmaster is built but switched off (it doesn't accept personal Gmail
    developer accounts). Memberships, fees, passes and other non-events are
    left out.

Not built yet: the Android app (stage 4). The old plain list is still at
`check.html`.

## Accounts and the password

**Accounts (invited friends).** Friends sign in with Google, or with a link or
code sent by email; only addresses you invite in Supabase can (open sign-up is
off). Accounts are in a free Supabase project; its tables and rules are in
`supabase/schema.sql`. After sign-in the app fetches the events file's password
from Supabase (only signed-in people can read it), so nobody types it. The
menu shows who is signed in and whether your changes are saved, with **Sign
out** (which saves first, then forgets your data, the unlock key and the copy
of the events on that device).

**What's yours is in your account:** likes, removed events, your type and area
fixes, your own events, and your type, price and place choices are kept in
Supabase (`user_data`, one row each; `docs/js/sync.js`) and are the same on
every device where you're signed in. Changes save a moment after you make them
(or when the device is back online), and other devices pick them up when the
app is opened or comes back to the front. The first time a device signs in,
what was already on it is added to your account; your saved choices win over a
new device's defaults.

How it's wired:

- The **nightly collection** writes the `DATA_PASSWORD` secret into Supabase
  (`app_secrets`), with the `SUPABASE_URL` and `SUPABASE_SECRET_KEY` secrets.
- The **"Publish the website" workflow** (`.github/workflows/pages.yml`)
  publishes `docs/` and adds `js/supabase-config.js` with the project address
  and its **publishable** key, from the `SUPABASE_URL` and
  `SUPABASE_PUBLISHABLE_KEY` secrets. The publishable key is made to be in a
  web page (the database rules protect the data); it's never in the
  repository, and a secret key put there by mistake stops the publishing. It
  needs **Settings → Pages → Source: GitHub Actions**.
- Without those settings the app works as before: the password screen below.

**Fixes for everyone (suggestions).** Signed in, "Wrong type?", "Wrong area?",
"Remove…", Restore and "Suggest a feature or change" don't open GitHub any
more. The owner's (yours: `role = 'owner'` in `profiles`) apply for everyone at
once ("Save for everyone", "Remove for everyone"); a friend's become
suggestions ("Save and suggest for everyone") that wait in the owner's
**Suggestions** tab (menu) with **Approve** / **Reject**. Approved fixes show on
every device straight away; the nightly collection then saves them in
`corrections.json`, `areas.json` and `removals.json` (step "Save fixes approved
in the app", `scripts/save-suggestions.mjs`, through the same scripts the
GitHub issues used) and marks them saved. Without accounts, the GitHub-issue
way still works (`.github/workflows/corrections.yml`).

**Theme:** menu → Types → Theme: Automatic (as the phone is set), Light or
Dark; it follows your account like your other choices.

**Removing someone:** delete them in Supabase (**Authentication → Users**);
their device is signed out the next time it's online. To be sure they can't
read the events any more, also change `DATA_PASSWORD` and run Collect events.

**Signing in from an iPhone home-screen app:** the email link opens in Safari,
which doesn't share sign-in with the home-screen app, so type the email's code
in the app instead (the "Magic link" email template has to show
`{{ .Token }}`).

**The password.** With `"encrypt": true` in `config.json` and the
`DATA_PASSWORD` secret set, the daily job publishes the events **encrypted**
(AES-GCM, with a key made from the password). With accounts, the app gets the
password from Supabase; without them, it asks for it. Each device remembers the
key after the first time. To change the password, edit the secret and run
Collect events (devices then unlock with the new one: from Supabase, or by
asking).

What it protects, and what it doesn't: anyone can still download the app's
code and the encrypted files, but the events are unreadable without the
password. `config.json` (accounts, search terms), `corrections.json` and
`cache/ocr.json` stay public, and so do the event files committed before the
password was turned on (they're in the repository's history). Each password
guess is deliberately slow, but a short, common phrase can still be guessed
by someone determined; a longer password is stronger.

## Google Calendar

**One event:** open it and tap **Add to Google Calendar**. Google's own
"new event" page opens with everything filled in; check it and tap **Save**.

**Your liked events and your own events, all at once:**
1. In the app: **☰ menu → Liked** (or **My events**) → **Export liked + my
   events (.ics)**. A file is saved to your downloads.
2. On a computer, open **calendar.google.com** → the gear → **Settings** →
   **Import & export** (left side) → **Select file from your computer** →
   pick the file → choose which calendar → **Import**.

Tip: import into a separate calendar (Settings → **Add calendar → Create new
calendar**, e.g. "Vancouver Events"), so you can delete it and import a
fresh file later without duplicates. "Multiple dates" series aren't exported
(their dates aren't known); ongoing events are exported as all-day spans.

**Bringing a Google Calendar into the app:**
1. On a computer, open **calendar.google.com** → the gear → **Settings** →
   under **Settings for my calendars**, click the calendar → **Integrate
   calendar** → copy **Secret address in iCal format**.
2. Paste that address into your browser's address bar: a `.ics` file
   downloads. (Keep the address private: anyone with it can read that
   calendar.)
3. In the app: **☰ menu → My events → Import a calendar file (.ics)**, pick a
   type for the events, then **Choose file…**.

Events from today to six months ahead are added to My events on that device.
Importing the same file again updates them instead of adding copies. (The app
can't read the secret address directly: Google doesn't allow other websites
to fetch it.)

## Instagram: keeping the token renewed

The Instagram token lasts 60 days. A weekly job (**Actions → Renew Instagram
token**) swaps it for a fresh one. It needs three more repository secrets
(**Settings → Secrets and variables → Actions → New repository secret**):

1. `META_APP_ID` and `META_APP_SECRET`: on developers.facebook.com open **My
   Apps → your app → App settings → Basic**; copy the **App ID**, then click
   **Show** next to **App secret** and copy it.
2. `GH_SECRETS_TOKEN`: on GitHub, click your picture → **Settings →
   Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token**. Name it "Renew Instagram token", set the longest
   expiry offered, choose **Only select repositories → vancouver-events**,
   and under **Repository permissions** set **Secrets** to **Read and write**.
   Generate it and copy it into the secret. Make a new one before it expires
   (GitHub emails you a reminder).

Then open **Actions → Renew Instagram token → Run workflow** once to check it
works. If the token ever stops working (for example after you change your
Facebook password), redo steps C-E of the Meta setup to make a new one.

To read more accounts, add their usernames to `sources.instagram.accounts`
in `config.json`. Only public Business or Creator accounts can be read.

**Listings in images (This Week in Van):** for accounts in
`sources.instagram.ocrAccounts`, the daily job also reads the text in each
slide of recent posts with free OCR (Tesseract), and turns "NAME - Venue"
lines under a "MONDAY, NOV 23" heading into events, typed by the slide's
category. Only that listing layout is understood so far. OCR can misread a
letter or two in names (e.g. "1Q 2000" for "IQ 2000"); dates are only taken
from a clear heading, otherwise the post goes to "Check post for details".
Each image is read once; results are kept in `cache/ocr.json` for 45 days.

**Posts that don't say when:** after each collection, the app tries to find
the event behind each "Check post for details" post. First it looks for an
event already listed (from Showpass, the City, web search) whose name clearly
appears in the post; the post's link is then added to that event. Unsure
matches are left alone. Optionally (off by default: set
`sources.tavily.postSearchesPerDay` above 0, 1 credit each) it also searches
the web for the rest, and uses an event page only if its name clearly matches
the post and its date is within four months after the post. Each post is
searched once (`cache/post-search.json`).

## Your own calendar (Bandsintown)

If Bandsintown's **Calendar Sync** adds concerts to your Google Calendar,
the collector can pick them up:

1. In Google Calendar on a computer: **Settings → (your calendar) →
   Integrate calendar → Secret address in iCal format** → copy it.
2. Add it as the repository secret `PRIVATE_ICAL_URL`.

Because the website is public, **only events from Bandsintown** are taken
from that calendar (without their descriptions). Nothing else from your
calendar is ever published.

## Adding venue calendars

Some venue and promoter websites offer an iCal feed (look for "Subscribe",
"iCal" or "Add to calendar"; WordPress sites often have one at
`/events/?ical=1`). Add it to `sources.ical.feeds` in `config.json`:

```json
{ "name": "Venue name", "url": "https://venue.example/events/?ical=1", "homepage": "https://venue.example/events/" }
```

Only add feeds the site offers for subscribing; the collector checks each
site's robots.txt before reading it.

## Venue websites

Venues without a feed are read from their own event lists
(`sources.venues.sites` in `config.json`), with a small reader for each kind
of website:

| Reader | Venues | How |
|---|---|---|
| `admitone` | Vogue Theatre, Biltmore Cabaret | The list the venue's site loads from AdmitONE, its ticket seller (`venueId` is in the venue's events page). One request per venue. |
| `webflow` | Hollywood Theatre | The event list page, plus each event's page for the year and door/show time (remembered for 3 days in `cache/venue-pages.json`). |
| `rickshaw` | Rickshaw Theatre | The home page's show list, plus each show's page for the door time ("DOORS: 7:00PM"; the page's "Doors: 11:59pm" box is a placeholder). |
| `rio` | Rio Theatre | The calendar's own listings feed (start and door times), plus each event's or film's WordPress record for the description. |
| `civic` | Orpheum, Queen Elizabeth Theatre, Vancouver Playhouse, ANNEX | Vancouver Civic Theatres' event list, plus each event's page for the start and door times, or every performance of a run. |
| `cinematheque` | The Cinematheque | Its calendar page (every screening, with the year), plus each film's page for director, year, running time and blurb (cached). |
| `tribe` | Roundhouse, Evergreen Cultural Centre, PNE (Pacific Coliseum, PNE Forum), Climb Base5; guides: Granville Island, Cycling BC (`categories: "vancouver-coast-mountains"`, its region) | The data feed of WordPress's "The Events Calendar" plugin. A date repeated after a title (" – Mon.Dec.07") is dropped. `schedules: [{ match, home }]`: a season listed once with a Date / Time / Visiting team table in its description (PNE's Goldeneyes) gets each game's opponent, and the table's time over the feed's. |
| `dirtyapron` | The Dirty Apron | The feed behind its class calendar. Private bookings are left out. |
| `farmersmarket` | Vancouver Farmers Markets | Each market's page: day, hours, season and closures. One event per market day. |
| `aletrail` | guide: BC Ale Trail | Its events page (exact times and places). Breweries within `radiusKm`; `exclude` drops titles with those words. |
| `gcal` | MakerLabs, Baaad Anna's | Their public Google Calendars, through Google's official Calendar API (`GOOGLE_CALENDAR_KEY` secret, below). `exclude` drops entries with those words. |
| `jsonld` | guides: Discover Surrey, Visit Richmond | Event pages with standard event data (`links`: a pattern for their paths). |
| `viff` | VIFF (VIFF Centre, and the festival in the fall) | Every showing on the What's On pages. Dates have no year; the weekday settles it. End time from the running time. |
| `squarespace` | Fox Cabaret, The Cobalt, Malkin Bowl | The events page; times come from each listing's "Google Calendar" link (exact UTC times). The site's JSON and iCal views are blocked by robots.txt, so they aren't used. |
| `eventorg` | guide: ACC Vancouver (Alpine Club) | The site's iCal feed (WordPress "Event Organiser", `?feed=eo-events`): every trip it ever had, about 8 MB, read once a night; the full description, and the map position. Old trips whose dates were lost come out dated the day the feed is made and are left out. |
| `bcmc` | guide: BC Mountaineering Club | Its trip list, plus each trip's page for the dates and times, meeting point and description (cached; read again when the trip moves to another day). |
| `bcplace` | BC Place (Whitecaps, BC Lions, stadium shows) | Its event records (no dates in them), plus each event's page for the date and time (cached). Records not changed for over a year aren't read. |
| `nhl` | Vancouver Canucks | The schedule data the NHL's website uses (`api-web.nhle.com`, no key): home games, exact times; postponed and cancelled games left out. Rogers Arena's own calendar turns away automated readers. |
| `warriors` | Vancouver Warriors (lacrosse) | The games' data inside the team's schedule page. Its times are worked out with B.C.'s old winter clock (UTC-8), so they're read that way (they matched Rogers Arena's listing on Dec 6), with a note to check the time. |
| `activenet` | guides: Metro Vancouver Parks, Vancouver community centres, Burnaby Parks & Rec | Recreation catalogues on ACTIVENet, through the public activity search their own pages use (`org`: the name in the catalogue's address). Only one-day activities, not children's programs (all ages under 18) or cancelled ones. `keywords`: only activities with one of these in their name (the City of Vancouver's catalogue has 16,000 programs, mostly classes and court bookings). |
| `weekly` | Vancouver Running Co. (Flight Crew run club) | A club's weekly run, on every such day of the window, while the club's own page still says it word for word (`check`, e.g. "Weekly Thursday (6:15pm)"); if it stops saying it, the runs drop out and the panel says why. Only for clubs that keep their own schedule page current. |

**Event guides** (`sources.guides.sites`) use the same readers but are a
source of their own: they list other places' events and don't sell tickets,
so they never lead a merged event or get a ticket card.

**Outdoor clubs** (ACC Vancouver, BCMC) list trips everywhere, so only
trips within `maxKm` (default 200 km: Whistler, the Coquihalla, Duffey Lake)
of downtown are kept; a trip without a map position needs a nearby place
in its title or meeting point (`nearby`, default list in
`lib/venues/trips.mjs`: Squamish, Garibaldi, Seymour, St David's, ...).
Cancelled trips and volunteer-instructor sign-ups are left out, times
that are only placeholders (2:44 PM) are dropped, and a ski week at a hut
is one trip shown on each of its days (`trip`), not "ongoing".

A site that fails keeps the upcoming events it had, and the panel says so.

**University sports** (UBC Thunderbirds, SFU Red Leafs) come in as iCal
feeds (`sources.ical.feeds`) with `onlyAt` (a pattern the location must
match: home games only), `location: "city-first"` ("Vancouver, B.C., War
Memorial Gymnasium") and `rename` (["Simon Fraser University", "SFU"]).

**Google Calendar key** (free, for the `gcal` venues):

1. On console.cloud.google.com: **Menu → IAM & Admin → Create a Project**,
   any name, **Create**. Skip anything about billing.
2. **Menu → APIs & Services → Library**: search "Google Calendar API", open
   it, **Enable**.
3. **Menu → APIs & Services → Credentials → Create credentials → API key**.
   Under **API restrictions** choose **Restrict key** → Google Calendar API.
   Leave application restrictions at None (GitHub's addresses change).
4. On GitHub: **Settings → Secrets and variables → Actions → New repository
   secret**, name `GOOGLE_CALENDAR_KEY`, value = the key. Run **Collect
   events**.

The refresh panel shows a count per venue. A venue that suddenly shows an
error or very few events has probably changed its website, and its reader
needs updating. `"enabled": false` skips a venue. When a page gives no clear
time, the event shows "Time not listed".

**Door times** are shown as "8 pm · doors 7 pm", or "doors 7 pm" when that's
the only time given. They come from the venue (AdmitONE, Hollywood) or from a
description saying "Doors 7pm" when that fits the start time (at most 3 hours
before it). AdmitONE's feed writes door times by the old Pacific winter clock
(an hour early); each run checks one event page per venue to confirm before
correcting them, and leaves door times out if the page doesn't settle it.

## Install it on your Android phone

1. Open **https://delizur.github.io/vancouver-events/** in **Chrome**.
2. Tap the **⋮** menu → **Add to Home screen** (or **Install app**) →
   **Install**.
3. Open it from your home screen. The first time, pick the types you want.

To add an event you found elsewhere (e.g. on Resident Advisor or Instagram):
in that app tap **Share → YVR Events**, then fill in the date and save. This
share option appears once the app is installed.

## One-time setup (about 20 minutes, easiest on a computer)

1. **Make the repository.** Sign up at github.com (free). Tap **+ → New
   repository**, name it `vancouver-events`, choose **Public** (free hosting
   needs this; your API keys stay private) and create it.
2. **Upload the files.** Unzip the folder. On the new repository's page, click
   **uploading an existing file**, drag in *everything inside* the folder, then
   **Commit changes**. Check that `.github/workflows/collect.yml` is there. If
   it isn't (some computers hide folders starting with a dot): **Add file →
   Create new file**, type `.github/workflows/collect.yml` as the name, paste
   in that file's contents and commit.
3. **Get the Ticketmaster key.** Sign up at developer.ticketmaster.com, open
   **My Apps**, and copy the **Consumer Key**.
4. **Store the key in GitHub.** In your repository: **Settings → Secrets and
   variables → Actions → New repository secret**. Name it
   `TICKETMASTER_API_KEY`, paste the key and save.
5. **Turn on the website.** **Settings → Pages**. Under *Build and
   deployment*, choose **Deploy from a branch**, then branch **main** and
   folder **/docs**, and save. Your page will be at
   `https://YOUR-GITHUB-NAME.github.io/vancouver-events/`.
6. **Run it for the first time.** Open the **Actions** tab (click **Enable** if
   asked), then **Collect events → Run workflow**. It takes 2–5 minutes. Open
   the finished run to see a summary of every source and the first 25 events.
7. **Check the result.** Open your page from step 5 (it can take a minute to
   appear the first time).

After this it runs every day at about 3:15 AM. To refresh at any other time,
go to **Actions → Collect events → Run workflow**. This works from a phone
browser too.

## Settings (`config.json`)

| Setting | What it does |
|---|---|
| `center`, `radiusKm` | The search area: 35 km around downtown, which covers Metro Vancouver. |
| `daysAhead` | How far ahead to collect (90 days). |
| `daysBehind` | How long events stay on the calendar after they happen (30 days). They are kept from the previous day's data, so the past fills in day by day. |
| `contact` | Optional email, sent to sources so they can reach you if there's a problem. |
| `sources.*.enabled` | Set to `false` to turn a source off. |
| `cityofvancouver.exclude` | City listings containing these words are skipped (council meetings, public hearings, etc.). |

## If something goes wrong

- **Ticketmaster says "not configured":** the secret's name isn't exactly
  `TICKETMASTER_API_KEY`.
- **The "Save the new events" step fails with a permission error:** go to
  **Settings → Actions → General → Workflow permissions**, choose **Read and
  write permissions** and save.
- **A source shows "error":** its message says why. Its earlier events stay
  until it works again.
- **GitHub pauses the daily schedule** (this can happen after long inactivity):
  open **Actions → Collect events** and click **Enable workflow**.

## For developers

Needs Node 22 or newer and has no dependencies.

- `npm test` runs the tests (the daily job runs them too).
- `npm run sample` builds `sample-output/` from the saved files in
  `fixtures/`. These are clearly labelled test data: listings copied from real
  Showpass and City of Vancouver data on 2026-11-28/29, plus invented `[TEST]`
  events.
- `node collect.mjs --only showpass` runs one source.
- To try the app on your computer, serve the `docs/` folder with any static
  web server (for example `npx serve docs`) and open it in a browser.

Each source lives in `sources/`. Shared code in `lib/` handles time zones
(B.C. has been UTC-7 all year since March 8, 2026, and this is built in, so
old time zone databases can't shift times), iCal feeds, type sorting,
non-event filtering, duplicate merging and polite HTTP requests (with a
robots.txt check).

The app is plain HTML, CSS and JavaScript in `docs/` (no build step):
`js/app.js` draws the screens; `js/calendar.js` (which events go on which
day, and where), `js/format.js` (dates, times, links) and `js/store.js`
(things saved on the phone) have no screen code and are tested with
`node --test`. `sw.js` keeps the app working offline.
