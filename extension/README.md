# CareerAI browser extension

Autofills job application forms from your CareerAI profile, and drafts answers
to the written questions ("Why do you want to work here?").

It talks to the deployed app, so it works as soon as you install it — there is
nothing to run locally.

## Install

Chrome, Edge, Brave or any Chromium browser:

1. On the repository page choose **Code → Download ZIP** and unzip it (or
   clone the repo). You need the `extension/` folder.
2. Open `chrome://extensions` (Brave: `brave://extensions`).
3. Turn on **Developer mode**, top right.
4. Click **Load unpacked** and choose the `extension/` folder, the one holding
   `manifest.json`.
5. Pin the CareerAI icon to your toolbar.

> Loading unpacked is the normal route until the extension is published to the
> Chrome Web Store, which costs a one-time $5 developer fee.

## Use it

1. Create an account at
   [ai-job-assistant-omega.vercel.app](https://ai-job-assistant-omega.vercel.app)
   and fill in your profile — or upload a PDF resume and let it fill the profile
   for you.
2. Click the extension icon and sign in with the same account. The dashboard and
   the extension stay signed in together.
3. Open any job application form. The extension detects the fields and offers to
   fill them from your profile.
4. Under a long-answer box, use **Draft answer** to write a response from your
   profile. Read it before you submit it.
5. If you type into a field it could not fill, it offers to remember that value
   for next time. Remembered values stay in this browser.

## What it can see

- `host_permissions: *://*/*`: the autofill has to run on whatever careers site
  you are on, and those live on every domain. The content script only reads form
  fields on the page you have open.
- When you autofill, the names, labels and placeholders of the form's fields are
  sent to the CareerAI backend so it can match them to your profile.
- When you draft an answer, the question, the page's main heading and the site
  name are sent, so the answer is about the right job.
- Nothing is sent until you click Autofill or Draft answer. Your sign-in token
  is kept in `chrome.storage.local`.

## Developing against local servers

Point `config.js` at localhost (the lines are commented at the bottom of the
file), then reload the extension at `chrome://extensions`:

```js
var API_BASE = 'http://localhost:5005';
var WEB_BASE = 'http://localhost:5173';
```

Swap them back before packaging a release, or the installed extension will try
to reach a server on the user's own machine.
