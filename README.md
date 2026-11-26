# CareerAI

A job application tracker with a browser extension that fills application forms for you.

- **Track** every application from saved to offer, and move it between stages as replies come in.
- **Autofill** application forms on any careers site from your saved profile.
- **Draft** answers to the written questions ("Why do you want to work here?") from your profile.
- **Import** your profile from a PDF resume.
- **Scan** your Gmail, read-only, for interview invites, rejections and offers.

Live: [ai-job-assistant-omega.vercel.app](https://ai-job-assistant-omega.vercel.app)

![Overview: the application pipeline and tracked applications](docs/dashboard.png)

| Profile | Sign in |
| --- | --- |
| ![Profile editor](docs/profile.png) | ![Sign-in page](docs/login.png) |

## How it fits together

```
 Browser extension            React web app
 (Manifest V3)                (Vite, Tailwind)
   autofill, answer drafts      tracker, profile, resume, Gmail
            \                    /
             \                  /
              Express API (Node)
              JWT auth, zod validation, rate limits
                     |
     Neon Postgres · Google Gemini · Gmail API (read-only)
```

| Part | Stack |
| --- | --- |
| Web app | React 19, React Router 7, Vite, Tailwind CSS 4 |
| API | Node.js, Express 5, JWT, bcrypt, zod, express-rate-limit |
| Database | Neon (serverless Postgres); an in-memory store when no database is set |
| AI | Google Gemini, with rule-based fallbacks when no key is set |
| Mail | Gmail API over OAuth 2.0 (`gmail.readonly`); Resend for password-reset email |
| Extension | Manifest V3, plain JavaScript, shadow-DOM UI |
| Hosting | Vercel (web app), Render (API) |

## Design decisions

- **Rules first, model second.** Autofill matches obvious fields (name, email, phone) with keyword rules, instantly and for free, and only asks the model about the fields the rules can't place. Resume parsing works the same way: a regex pass, then the model refines it.
- **Works without any keys.** With no Gemini key, autofill uses its rules and resume parsing uses regex. With no database, the API runs on an in-memory store, which is useful for local development and tests.
- **Gmail is read-only and minimal.** One scope, `gmail.readonly`. A scan reads subject, sender, date and snippet; message bodies are never opened and emails are never stored. Disconnecting revokes the token at Google.
- **Password reset tokens are never stored.** Only a SHA-256 hash is kept, links expire in 60 minutes and work once, and the response is identical for known and unknown addresses.
- **The extension can't be restyled or spoofed by the page.** Its UI lives in a shadow root, and the bridge that syncs sign-in between the web app and the extension only accepts messages from the web app's exact origin.

## Run it locally

Requires Node.js 18 or later.

```bash
git clone https://github.com/Soumy27/ai-job-assistant.git
cd ai-job-assistant
```

**API** on port 5005:

```bash
cd backend
npm install
cp .env.example .env
npm start
```

Only `JWT_SECRET` is required. Leave `DATABASE_URL` empty to use the in-memory store. Every other variable switches on one feature; `.env.example` lists them.

**Web app** on port 5173, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

**Extension:** open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the `extension/` folder. It points at the live servers by default; [extension/README.md](extension/README.md) shows how to point it at localhost.

## Tests

```bash
cd backend
npm test
```

34 tests on Node's built-in runner, against the in-memory store with no network: auth, password reset (expiry, replay, enumeration), application changes, Gmail disconnect, account deletion, and resume parsing against generated PDFs.

## Deploying

[DEPLOYMENT.md](DEPLOYMENT.md) covers Render, Vercel and the Google OAuth setup. [render.yaml](render.yaml) is a Render Blueprint for the API.

## Status and limits

Working end to end: accounts, password reset, profile, resume import, the tracker, Gmail scan, autofill, answer drafts, account deletion.

Not done yet:

- **The extension is not on the Chrome Web Store**, so installing it means Developer mode. Publishing needs a one-time $5 developer account.
- **Gmail for the public needs Google verification.** `gmail.readonly` is a restricted scope; until Google verifies the app, people see an "unverified app" warning and there is a 100-user cap.
- **Reset email needs a verified domain.** Without `RESEND_API_KEY` the link only goes to the server log, and Resend's test sender delivers only to your own address.
- **The free Render tier sleeps** after 15 minutes idle, so the first request after a pause takes about 30 seconds.

## License

No license has been chosen yet, so all rights are reserved by default.
