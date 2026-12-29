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

Environment variables:

| Name                  | Default                 | Purpose                                                       |
| --------------------- | ----------------------- | ------------------------------------------------------------- |
| `GHOST_URL`           | `http://localhost:2368` | Ghost site URL                                                |
| `GHOST_ADMIN_API_KEY` | required                | Custom integration Admin API key, `id:secret`                 |
| `PORT`                | `3000`                  | Listen port                                                   |
| `HOST`                | `127.0.0.1`             | Listen host; use `0.0.0.0` in a container                     |
| `CORS_ORIGIN`         | Ghost URL origin        | Comma-separated browser origins allowed to call the API       |
| `ALLOWED_LABELS`      | unset (any label)       | Optional comma-separated list or JSON array of allowed labels |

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
along with optional `CORS_ORIGIN` and `ALLOWED_LABELS`. `PORT` and `HOST` are
Node-only and ignored on Workers.

The Worker exposes the same routes (`/api/label`, `/rsvp/confirm`, `/health`,
`/card.js`, `/embed/preview`, `/embed-preview.css`) and static assets, bundled
from `public/` at build time. Point the theme or card `data-endpoint` at the
Worker URL or a custom domain.

## Multiple Ghost Sites / Clients

A single Worker can serve multiple Ghost sites. Configure tenants with:

- `TENANTS` (**Variable**, JSON object keyed by tenant id): each entry has
  `ghostUrl`, optional `corsOrigins` (defaults to the `ghostUrl` origin),
  optional `allowedLabels` (per-tenant label allowlist), optional `hosts`
  (custom hostnames mapped to the Worker), and optional `path` (defaults to the
  tenant id).
- `TENANT_ADMIN_KEYS` (**Secret**, JSON object keyed by tenant id): maps each
  tenant id to that client's Ghost Admin API key (`<key id>:<secret>`). For
  local development the key may instead be an `adminKey` field inside the
  matching `TENANTS` entry.

Example `TENANTS` variable:

```json
{
  "acme": {
    "ghostUrl": "https://acme.ghost.io",
    "corsOrigins": ["https://acme.ghost.io", "https://acme.com"],
    "allowedLabels": ["Spring Lightning Talks", "Autumn Community Meetup"],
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

Routing is per request:

- Path routing: `/t/<path>/...` (for example
  `https://<worker>/t/acme/api/label`, `https://<worker>/t/acme/rsvp/confirm`,
  `https://<worker>/t/acme/card.js`). `card.js` defaults to a relative
  `api/label` URL, so a card loaded from `/t/acme/card.js` posts to
  `/t/acme/api/label` automatically.
- Host routing: add `hosts` and map those custom hostnames/domains to the same
  Worker via Cloudflare routes/domains; requests use `/api/label`, `/card.js`,
  and `/rsvp/confirm` directly on that host.
- Unknown tenant paths and unmatched hosts return `404`. Each tenant has its own
  Ghost client cache, `corsOrigins`, and `allowedLabels`.

`allowedLabels`/`corsOrigins` restrict what a tenant's URL can do and reject
browser calls from other origins, but CORS is not authentication: server-side
callers can omit `Origin`. The Admin API keys stay server-side, and RSVP
confirmation still requires the member's real `uuid` (double opt-in), so only
confirmed members get event email. Add per-tenant rate limiting or Turnstile if
public abuse becomes a concern. One push and one `wrangler deploy` updates every
tenant. For isolation instead, one Worker per client remains supported via
Wrangler environments (see **Onboarding a New Client / Ghost Site Checklist**).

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

### Configure the Worker

1. Set a unique Worker name in `wrangler.toml` (for example
   `ghost-labeler-acme`) so it does not collide with other clients.
2. Set `[vars]`:
   - `GHOST_URL = "https://<client-site>.ghost.io"`
   - `CORS_ORIGIN = "https://<client-site>.ghost.io,https://<custom-domain>"`
     (include every browser origin the client's site uses)
   - optional `ALLOWED_LABELS = "Event One,Event Two"`
3. Store the Admin API key as a **runtime secret**:
   `npx wrangler secret put GHOST_ADMIN_API_KEY` or Cloudflare dashboard →
   **Workers & Pages → `<worker-name>` → Settings → Runtime variables and
   secrets → Add → Secret**, name `GHOST_ADMIN_API_KEY`, value
   `<key id>:<secret>`. Never put it in `wrangler.toml` or commit it, and do
   not use **Builds → Variables and secrets** — that section is build-time only.
4. Deploy with `npx wrangler deploy` and note the printed Worker URL
   (`https://<worker>.<account>.workers.dev` or the custom domain).
5. Verify `https://<worker>/health` returns `{"ok":true}` and
   `https://<worker>/card.js` returns `200`.

### Point the client's Ghost site at the Worker

1. **Ghost Events theme (`dope`):** Ghost Admin → Themes → Customize →
   **Event signup endpoint** → `https://<worker>/api/label`. No Code Injection
   is needed.
2. **Other themes / embeddable card:** Ghost Admin → Settings → Code
   Injection → Site Footer, add
   `<script src="https://<worker>/card.js" defer></script>`, then add an HTML
   card per event with `data-ghost-label-card` and `data-label="Event Name"`.
3. **Confirmation automations:** in Ghost Admin → Automations, create one
   **Label added** automation per event label. The email link uses
   `https://<worker>/rsvp/confirm?email=%%{email}%%&uuid=%%{uuid}%%&event=<encoded event%20name>`.
   Ghost Pro includes Mailgun for these emails; self-hosted Ghost needs
   outbound email configured.
4. If `ALLOWED_LABELS` is set, include each event label; its derived
   `<event>-rsvp-confirmed` label is allowed automatically.
5. **Test:** sign up on an event page with a real email, click the confirmation
   link from the real automation email (or local helper), and verify the member
   has both the event label and `<event>-rsvp-confirmed` after refreshing Ghost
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

`GET /rsvp/confirm?email=<email>&uuid=<member uuid>&event=<event label>`
confirms an RSVP. The member must exist, the `uuid` must match, and the member
must already have the event label; the service then adds
`<event label>-rsvp-confirmed` using the same member label update plumbing as
`POST /api/label` (existing labels are preserved, then the confirmed label is
added through the same Ghost member update path).

With `Accept: application/json`:

- `200` `{ "ok": true, "status": "confirmed" | "already-confirmed", "event", "label", "member": { "id", "email", "labels" } }`
- `400` invalid link, missing member or event label, or a label not in
  `ALLOWED_LABELS` (the allowlist accepts either the event label or its
  `-rsvp-confirmed` form).

Without JSON `Accept` it returns a small HTML confirmation page for the email
link.

Ghost's email preview and test sends render with a synthetic member
(`jamie@example.com`, zero `uuid`), so their links are rejected with a clear
message and cannot confirm a real RSVP. Test the link with a real member.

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
Clicking the link adds `<event label>-rsvp-confirmed`, so event mail can target
only confirmed members.

Example in **Ghost Admin → Automations**:

- **Trigger:** Label added → `Spring Lightning Talks`
- **Action:** Send email
- **Subject:** `Confirm your RSVP for Spring Lightning Talks`
- **Email body:** a link to

```
https://labels.example.com/rsvp/confirm?email=%%{email}%%&uuid=%%{uuid}%%&event=Spring%20Lightning%20Talks
```

Ghost replaces `%%{email}%%` and `%%{uuid}%%` per member wherever they appear
in the rendered email, including inside the link's query string. The browser
sends the resulting URL as ordinary `email`, `uuid`, and `event` query
parameters to `/rsvp/confirm`. Only a real automation send contains the
member's real `uuid`; Ghost preview/test emails use a placeholder member and
their links are rejected.

One automation per event label is needed because the label trigger targets one
label. The service verifies the member `uuid` and that the member already has
the event label before adding `Spring Lightning Talks-rsvp-confirmed`. Without
a confirmation automation, event labels can still be used as a plain RSVP
list.

To test locally without Mailgun, sign up on the event page with a real email,
then open `/rsvp/confirm?email=...&uuid=...&event=...` using that member's
`uuid` from the Ghost Admin API.

## Initial Setup Checklist

1. **Deploy the Worker once.** In `wrangler.toml` `[vars]`, set
   `GHOST_URL = "https://your-site.ghost.io"` and optionally
   `CORS_ORIGIN = "https://your-site.ghost.io"` and `ALLOWED_LABELS = "..."`.
   From `label-service/`, run
   `npx wrangler secret put GHOST_ADMIN_API_KEY` (use the
   `<key id>:<secret>` from a Ghost custom integration), then
   `npx wrangler deploy`. Alternatively use the Cloudflare dashboard:
   **Workers & Pages → `ghost-member-label-service` → Settings → Runtime
   variables and secrets** — `GHOST_URL`/`CORS_ORIGIN`/`ALLOWED_LABELS` are
   **Variables**, and `GHOST_ADMIN_API_KEY` is a **Secret**. Keep
   `wrangler.toml` in sync for future deploys. Ignore **Builds → Variables and
   secrets**; that is build-time configuration, not Worker runtime config.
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
     Worker endpoint.
2. **Add the confirmation automation** in Ghost Admin → Automations:
   - Duplicate an existing `Confirm RSVP — …` automation.
   - Change the trigger to the new event label.
   - Update the subject/name.
   - In the email link, only change the `event` query parameter:
     `https://<worker>.workers.dev/rsvp/confirm?email=%%{email}%%&uuid=%%{uuid}%%&event=Spring%20Lightning%20Talks`
   - The Worker URL stays the same; `Spring%20Lightning%20Talks` becomes the new
     event name.
3. **Nothing else** unless you set `ALLOWED_LABELS`: if that allowlist is
   enabled, add the new event name there (the derived
   `<event>-rsvp-confirmed` label is automatically allowed). If
   `ALLOWED_LABELS` is unset, no config change at all.

So:

- **Theme card / embed card**: just change `data-label` (or the post title) per
  event.
- **Confirmation email**: one Ghost automation per event label, but the link
  host is constant — only the `event=` value changes.
- **Cloudflare**: deploy once; no per-event deploy or URL copying.

## Embeddable card (any Ghost theme)

For Ghost Pro sites or themes you do not want to edit, the service hosts
`/card.js`, a self-contained script that renders and wires up accessible signup
cards from plain HTML. No theme changes are needed.

Add the script once in **Ghost Admin → Settings → Code Injection → Site Footer**:

```html
<script src="https://labels.example.com/card.js" defer></script>
```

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

- `data-label` is required and must match the Ghost label name (case does not
  matter) so the right **Label added** automation fires.
- `data-title`, `data-text`, `data-button`, and `data-eyebrow` are optional.
- `data-success` and `data-already` are optional status templates; `{label}` is
  replaced with the card's label.
- `data-endpoint` is optional; by default the card posts to `/api/label` on the
  same origin as `/card.js`. Use it if the script is served from a CDN or
  another host.
- Multiple cards on one page are isolated: each gets its own form, unique input
  id, button state, and status region. The script uses `form` markup so Enter
  submits and labels are associated with inputs.
- Preview the card locally at `http://localhost:3000/embed/preview`.
- Set `ALLOWED_LABELS` in production if only specific lead-magnet labels should
  be accepted from the public endpoint.

## Notes

- Labeling an existing member happens immediately on submit. Unlike Ghost's
  magic-link signup for new members, there is no email verification step before
  the label (and any label-triggered automation) runs. Keep the endpoint on the
  Ghost site's origin allowlist and rate-limit at your proxy if it is public.
- No email is sent by this service. The Ghost automation attached to the label
  is what sends the lead magnet or confirmation.
