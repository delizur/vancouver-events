# Vancouver Events — stage 3: the calendar app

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
- **Types:** rave / club night, concert, market / craft fair, arts workshop /
  art crawl, festival / community, comedy / theatre, sports / fitness, tours /
  food & drink, other. The app asks which you want the first time; the filter
  button changes it.
- **Curate:** on any event, **♥ Like** it, **Hide** it (just this event,
  every date of it, or everything at that venue), or say it has the **wrong
  type**. Events similar to ones you liked (same series or venue) get a ✦.
  The filter button has "only show liked", your hidden list (to undo), and
  backup / restore. Likes and hides stay on your phone.
- **Type fixes for everyone:** "Wrong type? → Save and send fix" opens a
  pre-filled GitHub issue; tap **Submit new issue**. A small workflow adds it
  to `corrections.json` (only issues you open are used), fixes today's events
  and closes the issue. The collector applies these fixes every day.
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
- **Sources:** Showpass (repeating series split into their dates) and the City
  of Vancouver calendar. Ticketmaster is built but switched off (it doesn't
  accept personal Gmail developer accounts). Memberships, fees, passes and
  other non-events are left out.

Not built yet: the Android app (stage 4), web search, Instagram and venue
calendars (stage 5). The old plain list is still at `check.html`.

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
