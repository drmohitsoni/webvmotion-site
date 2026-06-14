# WEBVMOTION — Deploy to your domain with Cloudflare (full guide)

This site is built for **Cloudflare Pages**. It is a static website **plus** a small
serverless backend (Cloudflare "Functions") so that login is *actually* secure —
passwords are hashed and never stored in the page, and the employee portal is locked
at the server before the page is even sent.

> **The single most important thing to understand:** the old portal had the staff
> password written inside the page (`const CREDS = ...`). Anyone could press
> *View Source* and read it. That has been removed. Real authentication needs a
> server, and the steps below set one up for free on Cloudflare.

---

## What's in this folder

```
index.html                ← your marketing website (now has Sign In / Get Started)
login.html                ← ONE login page (Customer + Team Member toggle)
signup.html               ← public customer sign-up
account.html              ← where customers land after signing in
portal.html               ← the employee dashboard (now locked behind login)
assets/auth.css           ← styling for the login/sign-up pages
robots.txt, _headers      ← SEO + security headers
functions/                ← the secure backend (runs on Cloudflare, not the browser)
  _lib.js                 ← password hashing + session signing
  _middleware.js          ← blocks /portal.html unless you're a logged-in employee
  api/signup.js           ← create customer account
  api/login.js            ← sign in (customer or employee)
  api/me.js               ← "who am I" session check
  api/logout.js           ← sign out
  api/admin-seed.js       ← one-time tool to create employee accounts
create-employee.html      ← optional in-browser helper for the admin-seed step
```

---

## Part 1 — Put the files on Cloudflare Pages

You can use the dashboard (no command line) — recommended — or Git.

### Option A: Direct upload (easiest)
1. Create a free account at https://dash.cloudflare.com
2. Left sidebar → **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
3. Name the project, e.g. `webvmotion`.
4. Drag the **entire contents of this folder** (including the `functions` folder) into
   the uploader, then **Deploy**.
5. You'll get a URL like `https://webvmotion.pages.dev`. The site is live, but login
   won't work yet — finish Part 2.

### Option B: Git (auto-deploys on every push)
1. Push this folder to a GitHub/GitLab repo.
2. Workers & Pages → **Create** → **Pages** → **Connect to Git** → pick the repo.
3. Build settings: **Framework preset = None**, **Build command = (leave blank)**,
   **Build output directory = `/`** (the repo root). Deploy.

---

## Part 2 — Turn on secure login (KV + secret)

The backend needs (a) a place to store accounts and (b) a secret to sign sessions.

### 2.1 Create the account storage (KV)
1. Workers & Pages → **KV** → **Create a namespace**. Name it `wvm-users`.
2. Open your Pages project → **Settings** → **Functions** → **KV namespace bindings**
   → **Add binding**:
   - **Variable name:** `WVM_KV`  *(must be exactly this)*
   - **KV namespace:** `wvm-users`
3. Save.

### 2.2 Add the session secret
1. Same project → **Settings** → **Environment variables** (Production) → **Add**:
   - **Name:** `SESSION_SECRET`
   - **Value:** a long random string (40+ characters). Generate one and keep it private.
     Example way to generate: in any browser console run
     `crypto.getRandomValues(new Uint8Array(32)).reduce((s,b)=>s+b.toString(16).padStart(2,'0'),'')`
2. **Encrypt** it (click the lock) and save.
3. **Re-deploy** (Deployments → … → Retry deployment) so the new settings load.

After this, **customer sign-up and sign-in work**.

---

## Part 3 — Create your employee account(s)

Employees can't sign themselves up — you provision them. Do this once.

1. Add a **temporary** environment variable to the Pages project:
   - **Name:** `ADMIN_SETUP_KEY`  **Value:** any long random string. Re-deploy.
2. Open `create-employee.html` (you can just open the file in your browser, or visit
   `https://YOUR-SITE/create-employee.html`). Fill in:
   - **Setup key:** the `ADMIN_SETUP_KEY` you just set
   - **Employee ID:** e.g. `WVM-2026-0601`
   - **Name:** e.g. `Mohit`
   - **Password:** a strong password
   - **Site URL:** your live URL
   Click **Create employee**. You should see a success message.
3. **IMPORTANT — lock it back down:** delete the `ADMIN_SETUP_KEY` variable and
   re-deploy. Now the seeding endpoint is permanently disabled. (You can also delete
   `functions/api/admin-seed.js` and `create-employee.html` entirely.)

Repeat step 2 for each team member before disabling.

> Prefer the command line? Same thing with curl:
> ```
> curl -X POST https://YOUR-SITE/api/admin-seed \
>   -H "Content-Type: application/json" \
>   -H "X-Setup-Key: YOUR_ADMIN_SETUP_KEY" \
>   -d '{"id":"WVM-2026-0601","name":"Mohit","password":"a-strong-password"}'
> ```

---

## Part 4 — Connect your own domain

1. If your domain isn't on Cloudflare yet: Cloudflare dashboard → **Add a site** →
   enter your domain → follow the steps to point your registrar's **nameservers** to
   the two Cloudflare nameservers shown. (Propagation can take a few hours.)
2. Open your Pages project → **Custom domains** → **Set up a custom domain** →
   enter `yourdomain.com` (and add `www.yourdomain.com` too). Cloudflare creates the
   DNS records and a free SSL certificate automatically.
3. Within a few minutes `https://yourdomain.com` serves your site with HTTPS.

That's it. No server to manage, no monthly fee on the free tier.

---

## How the login flow works (quick mental model)

- **Customer** visits `/signup.html` → account saved (hashed) in KV → lands on `/account.html`.
- **Customer** later visits `/login.html` (Customer tab) → `/account.html`.
- **Employee** visits `/login.html` (Team Member tab) → `/portal.html`.
- Anyone typing `/portal.html` directly without an employee session is bounced to login
  **by the server** (`functions/_middleware.js`) — they never receive the portal page.
- "Sign out" clears the session cookie.

---

## Want the strongest possible employee security? (optional upgrade)

For the staff portal specifically, you can add **Cloudflare Access** (Zero Trust) on
top of this. It puts Cloudflare's own login (email one-time-codes, Google, etc.) in
front of `/portal.html`, with no passwords for you to manage at all:

Zero Trust dashboard → **Access** → **Applications** → **Add a self-hosted app** →
domain `yourdomain.com`, path `/portal.html` (or `/portal*`) → add a policy that
allows only your team's email addresses. Free for up to 50 users. This is belt-and-
suspenders on top of the login already built here.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Server not configured. Set SESSION_SECRET." | Add `SESSION_SECRET` env var (Part 2.2) and re-deploy. |
| "Account storage not configured." | Add the `WVM_KV` binding (Part 2.1) and re-deploy. |
| Employee login says "Invalid Employee ID or password" | Run Part 3 to create the account; check the ID matches exactly. |
| Login works but `/portal.html` redirects to login | You signed in as a Customer. Use the **Team Member** tab. |
| Changes not showing | Re-deploy; Cloudflare caches static files (hard-refresh with Ctrl/Cmd+Shift+R). |

---

## Run it locally before deploying (optional)
If you have Node installed:
```
npm install -g wrangler
wrangler pages dev .
```
This serves the site with Functions at `http://localhost:8788`. For local login you'll
need a local KV + secret; the dashboard route above is simpler for most people.
