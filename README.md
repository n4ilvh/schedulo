# Schedulo

Turn a weekly university timetable into recurring Google Calendar events. Check the scanned classes, correct their details, choose semester dates and skip breaks. You can also download an iCalendar file.

## Start locally

Install Node.js 22 or newer. From the folder containing this README, run

```sh
npm ci
npm start
```

Open [localhost:3000](http://localhost:3000). Express serves the website and API together. Use **How it works → Enter classes manually** to try editing and downloading a calendar without credentials.

To paste an image, copy a screenshot and press **Ctrl+V** on Windows or Linux, or **⌘V** on Mac, while on the upload screen. On macOS, **Control+Shift+Command+4** copies a selection to the clipboard. Wait for the preview, then choose **Scan timetable**. A copied URL does not contain image data.

Run `npm test` for the automated tests. They use local fixtures and simulated Google responses. Run `npm run dev` to restart the server automatically during development.

## Enable image scanning

1. Copy `.env.example` to `.env` beside `server.js`. Keep that file private.
2. Create a [Gemini API key](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY`. The default model is `gemini-flash-latest`. You can set `GEMINI_MODEL` to a model available to your account that supports images and structured JSON.
3. Restart the server. Choose, drop or paste one PNG, JPEG or WebP image up to 4 MB. Crop out names and student IDs before scanning. **Scan timetable** sends the image through the server to Gemini. Schedulo keeps the upload in memory and does not write it to disk.

Check all results against the original. Weekdays and class times must be visible. The app assumes weekly classes that start and end on the same day. It does not infer rotating weeks, holidays or special exam schedules.

## Enable Google Calendar

1. In [Google Cloud Console](https://console.cloud.google.com/), enable the Google Calendar API. Configure Google Auth Platform for your project. If your app is in testing, add your Google account as a test user.
2. Create an OAuth client of type **Web application**. Add the exact authorized redirect URI `http://localhost:3000/oauth2callback`. Open the app using `localhost` so the browser uses the same session cookie on return.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. If you change the origin or port, update `GOOGLE_REDIRECT_URI` and the authorized redirect URI to match.
4. Restart the server. Choose **Connect Google**, grant calendar event access and return to Schedulo. Check the campus time zone, which defaults to Toronto, before confirming. The semester and break ranges include both endpoints.

Schedulo writes to the signed-in account’s primary calendar only after confirmation. A retry of the same unchanged export reuses the event IDs. Starting over makes a new export, which can create duplicates. For file import, open Google Calendar on a computer, go to **Settings → Import & export** and select `schedulo.ics`. Use one export method per timetable.

## Project layout

- `public/index.html`, `styles.css` and SVG artwork define the interface. Fonts are served locally from npm packages.
- `public/script.js` handles the screens, class editor and draft. `public/api.js` handles requests and downloads.
- `public/schedule.js` shares class and semester validation between the browser and server.
- `server.js` serves the app, validates uploads and manages OAuth sessions.
- `integrations.js` handles Gemini and Google Calendar requests.
- `calendar.js` builds recurring events, break exceptions and calendar files.
- `test/` contains the automated tests.

## Publishing
See [the Vercel guide](DEPLOY.md) for deployment, session storage, limits and Google configuration.
