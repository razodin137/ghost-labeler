# Ghost member label service

Ghost's signup forms add labels only to new members: when the email already
belongs to a member, Ghost sends a sign-in link and ignores the `labels` field.
This service adds the label either way, through Ghost's Admin API. Adding a
label this way still fires Ghost's **Label added** automation trigger, so lead
magnets work for existing members too.

The service uses no npm dependencies. It runs on Node 22+ and also on
Cloudflare Workers without code changes: the Worker is a thin "hat"
(`worker/index.js` + `wrangler.toml`) on the same `src/` core, while Node
keeps `npm start`. So, if you want to put it on a vanilla Node server or on
Cloudflare, it's up to you. See **Cloudflare Workers** below.

## Setup

1. In Ghost Admin, go to **Settings → Integrations → Add custom integration**,
   name it `Ghost Events Labels`, and copy its **Admin API key** (`id:secret`).
2. Create `label-service/.env` from `.env.example` and set
   `GHOST_ADMIN_API_KEY`. `GHOST_URL` defaults to `http://localhost:2368`,
   `PORT` to `3000`.
3. Start it: `cd label-service && npm start`.

4. Point the theme at it. The theme reads
   `window.GHOST_EVENTS_LABEL_ENDPOINT` / the signup card's
   `data-label-endpoint` attribute first, then falls back to
   `http://localhost:3000/api/label`. The `dope` theme exposes this as the
   custom theme setting `event_signup_endpoint`.
5. Create two Ghost pages (or posts) for RSVP confirmation redirects: slug
   `rsvp-confirmed` (title `RSVP confirmed!`) and slug `rsvp-error` with the
   message `Error, please contact the site owner at email@example.com.`
   Confirmation cards use `data-success-url="/rsvp-confirmed/"` and
   `data-error-url="/rsvp-error/"`; also set `SITE_OWNER_EMAIL` for
   Worker-rendered `/rsvp/confirm` error pages.

Environment variables:

| Name                  | Default                 | Purpose                                                       |
| --------------------- | ----------------------- | ------------------------------------------------------------- |
| `GHOST_URL`           | `http://localhost:2368` | Ghost site URL                                                |
| `GHOST_ADMIN_API_KEY` | required                | Custom integration Admin API key, `id:secret`                 |
| `PORT`                | `3000`                  | Listen port                                                   |
| `HOST`                | `127.0.0.1`             | Listen host; use `0.0.0.0` in a container                     |
| `CORS_ORIGIN`         | Ghost URL origin        | Comma-separated browser origins allowed to call the API       |
| `ALLOWED_LABELS`      | unset (any label)       | Optional comma-separated list or JSON array of allowed labels |
| `SITE_OWNER_EMAIL`    | `email@example.com`     | Contact email on `/rsvp/confirm` HTML error pages              |

## Cloudflare Workers

Workers support is a hat, not a port. The same `src/` code runs unchanged on
both runtimes: Node keeps `src/index.js` + `src/server.js` and `npm start`,
while the Worker adds only `worker/index.js` and `wrangler.toml`. There are no
runtime branches in `src/` and no configuration switch between the two.

Local development (Wrangler reads `.env` / `.dev.vars`):

```sh
npx wrangler dev
```

Deploy:

```sh
npx wrangler secret put GHOST_ADMIN_API_KEY
npx wrangler deploy
```

Set `GHOST_URL` in `wrangler.toml` `[vars]` (defaults to
`http://localhost:2368` for local dev; use the public Ghost URL in production)
along with optional `CORS_ORIGIN`, `ALLOWED_LABELS`, and `SITE_OWNER_EMAIL`.
`PORT` and `HOST` are Node-only and ignored on Workers.

The Worker exposes the same routes (`/api/label`, `/rsvp/confirm`, `/health`,
`/card.js`, `/embed/preview`, `/embed-preview.css`) and static assets, bundled
from `public/` at build time. Point the theme or card `data-endpoint` at the
Worker URL or a custom domain.

## Multiple Ghost Sites / Clients

- One Worker, one deploy serves all tenants.
- Configure `TENANTS` (**Variable**, JSON object) and `TENANT_ADMIN_KEYS`
  (**Secret**, JSON object mapping tenant id → `<key id>:<secret>`).
- Each tenant has its own `ghostUrl`, `corsOrigins`, `allowedLabels`, optional
  `siteOwnerEmail`, optional `hosts`, and optional `path` (defaults to tenant
  id).
- Routing:
  - Path: `/t/<path>/...` — e.g. `/t/acme/api/label`,
    `/t/acme/rsvp/confirm`, `/t/acme/card.js`
  - Host: `hosts: ["labels.acme.com"]` mapped to the Worker via Cloudflare
    routes/domains → `/api/label`, `/card.js`, `/rsvp/confirm`
- Unknown tenant paths and unmatched hosts return `404`.
- Each tenant gets its own cached Ghost client, `corsOrigins`, and
  `allowedLabels`.
- `card.js` resolves its default endpoint relative to its script URL, so
  `/t/acme/card.js` posts to `/t/acme/api/label` automatically.
- Existing single-tenant env config (`GHOST_URL` + `GHOST_ADMIN_API_KEY`) still
  works when `TENANTS` is unset, so the live Worker remains functional as-is
  until you add tenants.

In Cloudflare dashboard → **Workers & Pages → `ghost-member-label-service` →
Settings → Runtime variables and secrets**:

- **Add → Variable**
  - Name: `TENANTS`
  - Value:

```json
{
  "acme": {
    "ghostUrl": "https://acme.ghost.io",
    "corsOrigins": ["https://acme.ghost.io", "https://acme.com"],
    "allowedLabels": ["Spring Lightning Talks", "Autumn Community Meetup"],
    "siteOwnerEmail": "owner@example.com",
    "hosts": ["labels.acme.com"],
    "path": "acme"
  },
  "beta": {
    "ghostUrl": "https://beta.ghost.io",
    "corsOrigins": ["https://beta.ghost.io"],
    "allowedLabels": ["Summer Lightning Talks"],
    "path": "beta"
  }
}
```

- **Add → Secret**
  - Name: `TENANT_ADMIN_KEYS`
  - Value:

```json
{ "acme": "key-id:secret", "beta": "key-id:secret" }
```

Notes:

- `TENANTS` and `TENANT_ADMIN_KEYS` are **runtime** variables/secrets, not
  **Builds → Variables and secrets**.
- `TENANTS` can also live in `wrangler.toml` under `[vars]` as a JSON string
   for deploy sync; `TENANT_ADMIN_KEYS` should stay a secret, not in
   `wrangler.toml` or git.
- `siteOwnerEmail` is optional per tenant; it falls back to `SITE_OWNER_EMAIL`
   (default `email@example.com`) and is shown on `/rsvp/confirm` HTML error
   pages. Each tenant's Ghost site still needs its own `/rsvp-confirmed/` and
   `/rsvp-error/` pages for card redirects.
- `allowedLabels`/`corsOrigins` restrict what a tenant's URL can do and reject
   browser calls from other origins, but CORS is not authentication: server-side
  callers can omit `Origin`. The Admin API keys stay server-side, and RSVP
  confirmation still requires the member's real `uuid` (double opt-in), so only
  confirmed members get event email. Add per-tenant rate limiting or Turnstile
  if public abuse becomes a concern.
- For isolation instead, one Worker per client remains supported via Wrangler
  environments (see **Onboarding a New Client / Ghost Site Checklist**).

## Onboarding a New Client / Ghost Site Checklist

For multiple clients on one Worker, add a tenant entry to `TENANTS` /
`TENANT_ADMIN_KEYS` and route it at `/t/<path>/...` or a custom host (see
**Multiple Ghost Sites / Clients**). The steps below describe a dedicated Worker
per client; the client intake and Ghost-side steps are the same either way.

### Ask the client for

1. **Ghost site URL(s).** Ask: "What is your Ghost site's public URL? Copy
   it from the address bar while signed in to Ghost Admin, or find it in Ghost
   Admin → Settings → Site. Include your `*.ghost.io` URL and any custom
   domain you use." The URL must be public HTTPS, not `localhost`.
2. **Admin API key.** Ask: "In Ghost Admin, open **Settings → Integrations →
   Add custom integration**, name it `Ghost Events Labels`, click **Create**,
   and copy the **Admin API key** (`<key id>:<secret>`). Send it through a
   secure channel — treat it like a password." Do not ask for a staff login;
   a custom integration key can be rotated or revoked at any time.

### Configure the tenant (shared Worker)

In Cloudflare dashboard → **Workers & Pages → `ghost-member-label-service` →
Settings → Runtime variables and secrets** (or matching `wrangler.toml` vars
plus a secret):

1. Add the client to the `TENANTS` **Variable** (JSON object):

   ```json
   "acme": {
     "ghostUrl": "https://acme.ghost.io",
     "corsOrigins": ["https://acme.ghost.io", "https://acme.com"],
     "allowedLabels": ["Spring Lightning Talks", "Autumn Community Meetup"],
     "siteOwnerEmail": "owner@example.com",
     "hosts": ["labels.acme.com"],
     "path": "acme"
   }
   ```

   `path` defaults to the tenant id and controls `/t/<path>/...` routing.
   `hosts` is optional and maps custom hostnames/domains to the same Worker.
   `corsOrigins` must include every browser origin the client's site uses;
   `allowedLabels` is that tenant's allowed event-label list; optional
   `siteOwnerEmail` sets the contact address for `/rsvp/confirm` error pages
   (falling back to `SITE_OWNER_EMAIL`, default `email@example.com`).

2. Add the client's Admin API key to the `TENANT_ADMIN_KEYS` **Secret**
   (JSON object), keyed by the same tenant id:
   `{"acme":"<key id>:<secret>"}`. Keep it in **Runtime variables and secrets**,
   not `wrangler.toml`, not git, and not **Builds → Variables and secrets**.
   For local development, `adminKey` can be placed in the tenant's `TENANTS`
   entry instead.

3. Save variables/secrets (they apply without a code change; use
   `npx wrangler deploy` if you edited `wrangler.toml`).

4. Confirm the tenant routes:
   - Path mode: `https://<worker>/t/<path>/health` → `{"ok":true}` and
     `https://<worker>/t/<path>/card.js` → `200`
   - Host mode: `https://<tenant-host>/health` → `{"ok":true}` and
     `https://<tenant-host>/card.js` → `200`
   - Unknown tenant paths/hosts return `404`.

For a dedicated Worker per client instead, see **Adding another client Worker**
below.

### Point the client's Ghost site at the Worker

Use the tenant base URL — `https://<worker>/t/<path>` for path routing or
`https://<tenant-host>` for host routing (dedicated Worker:
`https://<worker>`):

1. **Ghost Events theme (`dope`):** Ghost Admin → Themes → Customize →
   **Event signup endpoint** → `https://<tenant-base>/api/label`. No Code
   Injection is needed.
2. **Other themes / embeddable card:** Ghost Admin → Settings → Code
   Injection → Site Footer, add
   `<script src="https://<tenant-base>/card.js" defer></script>`, then add an
   HTML card per event with `data-ghost-label-card` and
   `data-label="Event Name"`. The script posts to `api/label` relative to its
   script URL, so path-tenant cards post to `/t/<path>/api/label`.
3. **Create the RSVP result pages.** In Ghost Admin, create a page (or post)
   at `/rsvp-confirmed/` (slug `rsvp-confirmed`, title `RSVP confirmed!`) and
   another at `/rsvp-error/` (slug `rsvp-error`) with the message
   `Error, please contact the site owner at email@example.com.` Confirmation
   cards use `data-success-url="/rsvp-confirmed/"` and
   `data-error-url="/rsvp-error/"`; also set `siteOwnerEmail` (or
   `SITE_OWNER_EMAIL`) to the site owner's address for `/rsvp/confirm` HTML
   error pages.
4. **Confirmation automations:** in Ghost Admin → Automations, create one
   **Label added** automation per event label. The email link uses
   `https://<tenant-base>/rsvp/confirm?email={email}&uuid={uuid}&label=<confirmation-label>`.
   The `label` value is the exact label added when the member confirms; use a
   URL-safe slug-style label such as `rsvp-confirmed-spring-lightning-talks` so
   there is nothing to URL-encode. Ghost Pro includes Mailgun for these emails;
   self-hosted Ghost needs outbound email configured.
5. If the tenant has `allowedLabels` (or a dedicated Worker has
   `ALLOWED_LABELS`), include each event label and each confirmed label used in
   `label=` links.
6. **Test:** sign up on an event page with a real email, click the confirmation
   link from the real automation email (or local helper), and verify the member
   has the event label and the exact confirmed label after refreshing Ghost
   Admin.

### Adding another client Worker

Do not use a new deployment or Git branch for a new client: deployments and
versions belong to one Worker, and branches are for code/build previews. Each
client needs a new Worker **name**. The cleanest way from this repo is a
Wrangler environment per client in `wrangler.toml`:

```toml
[env.acme]
name = "ghost-labeler-acme"

[env.acme.vars]
GHOST_URL = "https://acme.ghost.io"
CORS_ORIGIN = "https://acme.ghost.io,https://acme.com"
ALLOWED_LABELS = "Spring Lightning Talks,Autumn Community Meetup"
```

`vars` are not inherited by environments, so repeat the client-specific vars in
each `[env.<client>.vars]` block. Top-level keys such as `main`, `rules`, and
`observability` are inherited. Then:

- `npx wrangler secret put GHOST_ADMIN_API_KEY --env acme`
- `npx wrangler deploy --env acme`

That creates a separate Worker (`ghost-labeler-acme`), with its own
`https://ghost-labeler-acme.<account>.workers.dev` URL and secrets. Cloudflare
has no "duplicate Worker" button; a Worker is created on its first deploy under
its `name`. If the repo is connected to Cloudflare Builds, each client Worker
needs its own build/deploy configuration (for example a deploy command using
`--env <client>`), or deploy it manually with the command above.

## API

`POST /api/label` with `application/json`:

```json
{ "email": "reader@example.com", "label": "Valentine's Day Meetup" }
```

`label` may also be an array `labels: [ "Label A", "Label B" ]`.
`application/x-www-form-urlencoded` is accepted too. `GET /health` returns
`{ "ok": true }`.

Responses:

- `200` `{ "ok": true, "status": "created" | "labeled" | "already-labeled", "member": { "id", "email", "labels" } }`
  - `created`: the email was not a member; a new member was created with the label.
  - `labeled`: the member existed and was missing at least one label; the
    labels were added while keeping every existing label.
  - `already-labeled`: the member already had all requested labels.
- `400` invalid email, label, body, or a label not in `ALLOWED_LABELS`.
- `403` request `Origin` is not in `CORS_ORIGIN` (same-origin requests to the
  service itself are allowed).
- `502` Ghost rejected the request or is unreachable.
- `404` unknown route.

New labels are created in Ghost automatically. A member's existing labels are
always sent back on update because Ghost replaces the whole label set on a
member edit.

### Existing member lookup

Ghost's email filter is case-sensitive. The service tries an exact match first
and falls back to Ghost's case-insensitive `search`, keeping only an exact
ascii-case-insensitive email match, so a member stored as `Reader@Example.com`
is still found when the form submits `reader@example.com`.

### Confirming RSVP

`GET /rsvp/confirm?email=<email>&uuid=<member uuid>&label=<confirmation label>`
confirms an RSVP. The member must exist and the `uuid` must match; if `email`
is supplied it must match too. The service adds the exact `label` value using
the same member label update plumbing as `POST /api/label` (existing labels are
preserved, then the confirmation label is added through the same Ghost member
update path). The service does not check which event label the member had; the
member's `uuid` link is the proof of mailbox access.

With `Accept: application/json`:

- `200` `{ "ok": true, "status": "confirmed" | "already-confirmed", "label", "member": { "id", "email", "labels" } }`
- `400` invalid link, missing member, or a label not in `ALLOWED_LABELS`.

Without JSON `Accept` it returns a small HTML confirmation page for the email
link. HTML error pages include `SITE_OWNER_EMAIL` (or the tenant's
`siteOwnerEmail`, defaulting to `email@example.com`) as the site owner contact.

Ghost's email preview and test sends render with a synthetic member
(`jamie@example.com`, zero `uuid`), so their links are rejected with a clear
message and cannot confirm a real RSVP. Test the link with a real member.

## Label Added Automation: Confirming Member Labels

A Ghost label is a segment of your member list: if someone has an event label,
you can email them about that event. Confirming a member's label is therefore
important — it is essentially like subscribing them to a new newsletter.

The public signup card will add a label to any email address typed into it,
whether or not that person actually signed up for your newsletter. So an event
label alone proves only that someone entered the address, not that the person
wants email about that event. That is why we confirm with the user: "Did you
intend to sign up for this?"

The answer is a simple two-step labelling process:

1. **Signup label (RSVP list):** the event CTA adds the event label (for
   example `Spring Lightning Talks`, conceptually `rsvp-<event-name>`). This
   puts the member on the RSVP list, but does not yet mean they have confirmed
   they want event email.
2. **Confirm by email (Label Added automation):** in Ghost Admin →
   Automations, a **Label added** trigger watches that event label. When the
   label is added, Ghost emails the member a "Confirm your RSVP" message with a
   link to the Worker:
   `https://<worker>/rsvp/confirm?email={email}&uuid={uuid}&label=rsvp-confirmed-spring-lightning-talks`.
   Ghost fills in that member's own email and member `uuid`. The `label` value
   is arbitrary: whatever you put after `label=` is the exact label applied on
   confirmation.
3. **Confirmed label:** clicking the link verifies the member `uuid` (and email
   when supplied) and adds the exact `label` value — for example
   `rsvp-confirmed-spring-lightning-talks`. Use URL-safe slug labels so the URL
   needs no percent-encoding; the member can have separate confirmed labels for
   multiple events.

Use the confirmed label for event announcements/newsletters; use the unconfirmed
event label only as the RSVP list. This two-step flow is double opt-in: it
proves the person with that address intended to sign up.

One **Label added** automation is needed per event label. Ghost Pro includes
Mailgun for these emails; self-hosted Ghost needs outbound email configured.
Ghost's preview/test email uses a placeholder member and cannot confirm a real
RSVP — only a real automation send contains the member's `uuid`.

## Theme card

The Ghost Events theme's event signup card posts
`{ email, label: "<event title>" }` to this service and shows the result in the
card. The label is the event title, matching the label Ghost would have created
for a new signup.

### Event posts

The theme shows the card and event date banner on posts tagged `Events` that
also carry an internal `#event-date-YYYY-MM-DD-HHMM` tag (for example
`#event-date-2027-04-15-1830`). Each event therefore gets its own label from
its title; labels can also be pre-created via
`POST /ghost/api/admin/labels/`.

When creating or updating an event post through the Ghost Admin API with HTML
content, pass `?source=html` (and `updated_at` when updating):

```
POST /ghost/api/admin/posts/?source=html
Authorization: Ghost <admin token>

{ "posts": [ {
    "title": "Spring Lightning Talks",
    "html": "<p>...</p>",
    "status": "published",
    "tags": [ { "name": "Events" }, { "name": "#event-date-2027-04-15-1830" } ]
} ] }
```

Without `?source=html`, Ghost ignores the `html` field and stores a blank
lexical document, so the rendered post body is empty.

### Confirming RSVP by email

Event labels mean "on the RSVP list". To send event email, create a Ghost
**Label added** automation per event label that sends a confirmation link.
Clicking the link adds the exact label in the `label=` query parameter, so event
mail can target only confirmed members.

Example in **Ghost Admin → Automations**:

- **Trigger:** Label added → `Spring Lightning Talks`
- **Action:** Send email
- **Subject:** `Confirm your RSVP for Spring Lightning Talks`
- **Email body:** a link to

```
https://ghost-member-label-service.jcamnorman.workers.dev/rsvp/confirm?email={email}&uuid={uuid}&label=rsvp-confirmed-spring-lightning-talks
```

For a tenant on the shared multi-tenant Worker, use that tenant's base URL
(for example `https://ghost-member-label-service.jcamnorman.workers.dev/t/acme/rsvp/confirm?...`
or `https://<tenant-host>/rsvp/confirm?...`).

Use Ghost's single-brace email tokens `{email}` and `{uuid}` in the automation
email link; Ghost replaces them per member wherever they appear, including
inside the link's query string. Do not wrap them in percent signs — use exactly
`{email}` and `{uuid}`. The browser sends the resulting URL as ordinary
`email`, `uuid`, and `label` query parameters to `/rsvp/confirm`. Only a real
automation send contains the member's real `uuid`; Ghost preview/test emails
use a placeholder member and their links are rejected.

One automation per event label is needed because the label trigger targets one
label. Whatever string you put in `label=` is the exact label applied to the
member after the `uuid` (and optional `email`) check — for example
`rsvp-confirmed-spring-lightning-talks`. Use a label that already exists (or is
allowed by `ALLOWED_LABELS`) and prefer lowercase hyphenated labels to avoid URL
encoding. Without a confirmation automation, event labels can still be used as
a plain RSVP list.

To test locally without Mailgun, sign up on the event page with a real email,
then open `/rsvp/confirm?email=...&uuid=...&label=...` using that member's
`uuid` from the Ghost Admin API.

## Initial Setup Checklist

1. **Deploy the Worker once.** In `wrangler.toml` `[vars]`, set
   `GHOST_URL = "https://your-site.ghost.io"` and optionally
   `CORS_ORIGIN = "https://your-site.ghost.io"`, `ALLOWED_LABELS = "..."`, and
   `SITE_OWNER_EMAIL = "..."`.
   From `label-service/`, run
   `npx wrangler secret put GHOST_ADMIN_API_KEY` (use the
   `<key id>:<secret>` from a Ghost custom integration), then
   `npx wrangler deploy`. Alternatively use the Cloudflare dashboard:
   **Workers & Pages → `ghost-member-label-service` → Settings → Runtime
   variables and secrets** — `GHOST_URL`/`CORS_ORIGIN`/`ALLOWED_LABELS` are
   **Variables**, and `GHOST_ADMIN_API_KEY` is a **Secret**. Keep
   `wrangler.toml` in sync for future deploys. Ignore **Builds → Variables and
   secrets**; that is build-time configuration, not Worker runtime config.
   Set `SITE_OWNER_EMAIL` to the site owner's contact address shown on RSVP
   confirmation error pages.
2. **Get the Worker URL.** `npx wrangler deploy` prints it, for example
   `https://ghost-member-label-service.<your-subdomain>.workers.dev`. To find
   it later: Cloudflare dashboard → **Workers & Pages** →
   `ghost-member-label-service` → **Settings → Domains & Routes**. Use this
   `https://...` URL in Ghost, not `http://localhost:8787`.
3. **Point event signup at the Worker.**
   - **Ghost Events theme (`dope`):** Ghost Admin → **Themes → Customize →
     Event signup endpoint** → `https://<worker-url>/api/label`. No Code
     Injection is needed; the theme already renders the event signup card.
   - **Other themes / embeddable card:** Ghost Admin → **Settings → Code
     Injection → Site Footer**, add this script once:
     `<script src="https://<worker-url>/card.js" defer></script>`. Then add an
     HTML card per event with `data-ghost-label-card` and
     `data-label="Event Name"`. The script posts to `/api/label` on the Worker
     origin by default.
   - **RSVP result pages:** create Ghost pages (or posts) at
     `/rsvp-confirmed/` (title `RSVP confirmed!`) and `/rsvp-error/` with the
     message `Error, please contact the site owner at email@example.com.`
     Confirmation cards should set `data-success-url="/rsvp-confirmed/"` and
     `data-error-url="/rsvp-error/"`.
4. **Check CORS.** `CORS_ORIGIN` must include the Ghost site origin (for
   example `https://your-site.ghost.io`, plus any custom domain used by the
   site). Same-origin requests to the Worker are allowed automatically.
5. **Add the confirmation automation per event label** (see **New Event
   Checklist** below).

## New Event Checklist

1. **Create the Ghost event post** as usual:
   - Tag: `Events`
   - Internal tag: `#event-date-YYYY-MM-DD-HHMM`, e.g. `#event-date-2027-06-17-1830`
   - Title: e.g. `Spring Lightning Talks` — the theme card automatically uses the
     post title as the label and posts
     `{ email, label: "Spring Lightning Talks" }` to the already-configured
     tenant endpoint.
2. **Add the event label to the tenant allowlist if one is configured:**
   - Shared Worker: add the exact event title to that client's
     `TENANTS.<tenant>.allowedLabels` list (Cloudflare → Runtime variables and
     secrets).
   - Dedicated Worker: add it to `ALLOWED_LABELS` (or leave `ALLOWED_LABELS`
     unset to allow all labels).
   - Also add the exact confirmed label used in the email link (for example
     `rsvp-confirmed-spring-lightning-talks`), and create that label in Ghost
     Admin if it does not exist yet. If no allowlist is configured, skip the
     allowlist part.
3. **Add the confirmation automation** in Ghost Admin → Automations:
   - Duplicate an existing `Confirm RSVP — …` automation.
   - Change the trigger to the new event label.
   - Update the subject/name.
   - In the email link, use the client's tenant base URL and change the
     `label` query parameter to the exact confirmed label:
     `https://<worker>/t/<path>/rsvp/confirm?email={email}&uuid={uuid}&label=rsvp-confirmed-spring-lightning-talks`
     (host routing: `https://<tenant-host>/rsvp/confirm?...`; dedicated Worker:
     `https://<worker>/rsvp/confirm?...`).
   - The tenant base URL stays the same; `rsvp-confirmed-spring-lightning-talks`
     becomes the new event's confirmed label.
4. **Nothing else** — no Cloudflare deploy or URL copying per event. Reuse the
   `/rsvp-confirmed/` and `/rsvp-error/` Ghost pages for confirmation cards;
   only each card's `data-label` changes per event.

So:

- **Theme card / embed card**: just change `data-label` (or the post title) per
  event; the tenant endpoint is already configured.
- **Confirmation email / card**: one Ghost automation per event label, and any
  confirmation card only changes `data-label`; the `/rsvp-confirmed/` and
  `/rsvp-error/` pages and the tenant base URL stay the same.
- **Cloudflare**: deploy once; no per-event deploy or URL copying. With a
  shared Worker, update that tenant's `allowedLabels` only if you use an
  allowlist.

## Embeddable card (any Ghost theme)

For Ghost Pro sites or themes you do not want to edit, the service hosts
`/card.js`, a self-contained script that renders and wires up accessible signup
cards from plain HTML. No theme changes are needed.

Add the script once in **Ghost Admin → Settings → Code Injection → Site Footer**:

```html
<script src="https://ghost-member-label-service.jcamnorman.workers.dev/card.js" defer></script>
```

If you are using the shared multi-tenant Worker with path routing, use that
tenant's script URL instead, e.g.
`https://ghost-member-label-service.jcamnorman.workers.dev/t/acme/card.js`
(or `https://<tenant-host>/card.js` for host routing).

Then add an HTML card in any post or page:

```html
<div
  data-ghost-label-card
  data-label="Spring Lightning Talks"
  data-title="Save your spot"
  data-text="Enter your email and we'll add you to the guest list."
  data-button="Sign up"
  data-eyebrow="Sign up"
></div>
```

### RSVP confirmed and error pages

For an RSVP confirmation card (for example, a card on a Ghost confirmation post
after a **Label added** automation), create two Ghost pages (or posts) once:

1. **RSVP confirmed page:** slug `rsvp-confirmed` at `/rsvp-confirmed/`, title
   `RSVP confirmed!`, with a short confirmation message.
2. **RSVP error page:** slug `rsvp-error` at `/rsvp-error/`, with the body
   `Error, please contact the site owner at email@example.com.` Replace
   `email@example.com` with the site owner's real address. Set
   `SITE_OWNER_EMAIL` (or the tenant's `siteOwnerEmail`) to the same address so
   the Worker's own `/rsvp/confirm` HTML error page shows it too.

Use this form template for the confirmation card. `data-label` must be the
confirmed label the card should add for that event:

```html
<div
  data-ghost-label-card
  data-label="rsvp-confirmed-spring-lightning-talks"
  data-eyebrow="RSVP"
  data-title="Confirm your RSVP"
  data-text="Enter the email you signed up with to confirm your spot."
  data-button="Confirm RSVP"
  data-success-url="/rsvp-confirmed/"
  data-error-url="/rsvp-error/"
></div>
```

On success (including `already-labeled`), the card redirects to
`data-success-url`; on a failed request it redirects to `data-error-url`.
Without those attributes, it shows inline status text as before.

- `data-label` is required and must match the Ghost label name (case does not
  matter) so the right **Label added** automation fires. For cards on a
  confirmation post, use the confirmed label (for example
  `rsvp-confirmed-spring-lightning-talks`); `/rsvp/confirm` adds the exact
  `label=` value passed in its link.
- `data-title`, `data-text`, `data-button`, and `data-eyebrow` are optional.
- `data-success` and `data-already` are optional status templates; `{label}` is
  replaced with the card's label. They are ignored when `data-success-url` is
  set. Without `data-success`, a new signup shows
  `Check your email for a link to confirm your signup!`; without `data-already`,
  an existing label shows `You're already on the list for {label}.`.
- `data-success-url` is optional; after a successful submission (including
  `already-labeled`) the card navigates to this URL instead of showing an
  inline success message.
- `data-error-url` is optional; when the request fails the card navigates to
  this URL instead of showing an inline error message. Client-side email
  validation still shows inline.
- `data-endpoint` is optional; by default the card posts to `api/label` relative
  to `/card.js` (so `/t/acme/card.js` posts to `/t/acme/api/label`). Use it if
  the script is served from a CDN or another host.
- Multiple cards on one page are isolated: each gets its own form, unique input
  id, button state, and status region. The script uses `form` markup so Enter
  submits and labels are associated with inputs.
- Preview the card locally at `http://localhost:3000/embed/preview`; the
  deployed Worker serves it at
  `https://ghost-member-label-service.jcamnorman.workers.dev/embed/preview`
  (or `/t/<path>/embed/preview` for a tenant). The preview includes both
  signup and RSVP confirmation cards with `data-success-url` /
  `data-error-url` examples.
- Set `ALLOWED_LABELS` (or per-tenant `allowedLabels`) in production if only
  specific lead-magnet labels should be accepted from the public endpoint.
- Keep `SITE_OWNER_EMAIL` (or per-tenant `siteOwnerEmail`) in sync with the
  contact email shown on the Ghost `/rsvp-error/` page.

## Notes

- Labeling an existing member happens immediately on submit. Unlike Ghost's
  magic-link signup for new members, there is no email verification step before
  the label (and any label-triggered automation) runs. Keep the endpoint on the
  Ghost site's origin allowlist and rate-limit at your proxy if it is public.
- No email is sent by this service. The Ghost automation attached to the label
  is what sends the lead magnet or confirmation.
