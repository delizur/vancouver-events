# Vancouver Events — stage 2: collecting events

This collects events around Vancouver once a day, sorts them by type, merges
duplicates and saves them for the calendar app (stage 3).

## What works now

- **Sources:** Ticketmaster (needs a free key), Showpass and the City of
  Vancouver calendar.
- **Types:** rave / club night, concert, market / craft fair, arts workshop /
  art crawl, plus festival / community, comedy / theatre, sports and other.
- **Times:** always Vancouver time. If a source doesn't publish a time, the
  event says "Time not listed"; times are never guessed. A club night that
  runs past midnight counts as one night.
- **Duplicates:** the same event from two sources becomes one event with both
  links.
- **Repeating and multi-day events** are handled. Events that run for weeks
  (light festivals, Christmas markets) are kept in an "Ongoing" group.
- **If a source breaks,** the others keep working, its last good events stay,
  and the page shows when each source last worked.
- **A temporary data-check page** lists everything collected. The real
  calendar replaces it in stage 3.

Not built yet: the calendar and filters, the Android app, web search,
Instagram, and venue calendars.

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

Needs Node 22 and has no dependencies.

- `npm test` runs the tests.
- `npm run sample` builds `sample-output/` from the saved files in
  `fixtures/`. These are clearly labelled test data: a few listings copied
  from real Showpass and City of Vancouver data on 2026-11-28, plus invented
  `[TEST]` events.
- `node collect.mjs --only showpass` runs one source.

Each source lives in `sources/`. Shared code in `lib/` handles time zones
(B.C. has been UTC-7 all year since March 8, 2026, and this is built in, so
old time zone databases can't shift times), iCal feeds, type sorting,
duplicate merging and polite HTTP requests (with a robots.txt check).
