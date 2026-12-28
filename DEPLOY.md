# Publish Schedulo on Vercel

## 1. Get your URL

Unzip the project and open the schedulo folder in a terminal with Node 22 or 24 installed. Run these commands from the folder containing package.json.

```sh
npm ci
npm test
npx vercel@latest login
npx vercel@latest --prod
```

Choose your personal account, create a new project, and accept the current folder and detected Express settings. Leave build command and output directory on automatic. Copy the stable production domain from Project → Settings → Domains. Use the stable domain for sign-in and your portfolio. The first deployment is public and supports **How it works → Enter classes manually** and .ics downloads.

Alternatively, import the unzipped source from a private Git repository at https://vercel.com/new. Keep .env and node_modules out of Git. Use the Hobby plan only for eligible personal, noncommercial use. Check current usage limits and avoid enabling paid upgrades if you need to stay free.

## 2. Configure production

Open the Vercel project → Settings → Environment Variables. Use Production scope only. Never put secrets in public files or chat.

- Connect a dedicated free Upstash Redis database via Vercel Marketplace. The app accepts KV_REST_API_URL and KV_REST_API_TOKEN from the integration, or set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN from the Upstash REST console. Use the write token. Do not use a redis:// connection string.
- Set SESSION_SECRET to a private random value generated locally with the command below. Keep it stable.
- Set GEMINI_API_KEY from https://aistudio.google.com/apikey for scanning. GEMINI_MODEL defaults to gemini-flash-latest. Check model availability and quotas. Use a project without paid billing to avoid Gemini charges.
- Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from your Google Cloud web OAuth client. Enable Calendar API and add your account as a test user in Google Auth Platform → Audience.
- Set GOOGLE_REDIRECT_URI to https://YOUR-DOMAIN/oauth2callback replacing YOUR-DOMAIN with your stable hostname. Add that exact URL under Authorized redirect URIs in Google Cloud. Keep the localhost URI separately for development.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## 3. Redeploy and check

Run `npx vercel@latest --prod` again or use Deployments → Redeploy. Open the stable domain in a private window. Scan a cropped timetable under 4 MB without student IDs, check its dates and download an .ics file. Connect a Google test account and confirm a short test export. Delete the test events afterwards.

Google testing limits direct exports to approved testers. Before opening OAuth to the public, complete Google's consent, domain, privacy policy and verification requirements as applicable. Visitors can download an .ics file without signing in.

## Operational notes

Vercel serves public assets directly. Redis stores Google session data for up to one hour and hashed visitor counters for up to 24 hours. Scans are limited to 15 per IP and 50 attempts across the site per UTC day. Temporary Gemini failures refund the IP allowance only. Shared campus networks may share a limit. These limits do not guarantee free service. Monitor provider usage. Scanning sends images to Gemini. Use separate credentials and databases for any preview environments. If Redis or credentials are unavailable, manual entry and downloads remain independent.
