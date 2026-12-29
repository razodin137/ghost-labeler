import { GhostError } from "./ghost.js"
import { InputError, confirmRsvp, labelMember } from "./label-member.js"

const MAX_BODY_BYTES = 16 * 1024
const JSON_TYPE = "application/json; charset=utf-8"
const JS_TYPE = "application/javascript; charset=utf-8"
const HTML_TYPE = "text/html; charset=utf-8"
const CSS_TYPE = "text/css; charset=utf-8"
const BODY_TOO_LARGE = "Request body is too large."
const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}
const HTML_UNSAFE = /[&<>"']/g
const TRAILING_SLASHES = /\/+$/
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function byteLength(value) {
  return encoder.encode(value).byteLength
}

function jsonResponse(statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)

  return new Response(body, {
    status: statusCode,
    headers: {
      "Content-Type": JSON_TYPE,
      "Content-Length": String(byteLength(body)),
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  })
}

function errorResponse(statusCode, message, extraHeaders = {}) {
  return jsonResponse(statusCode, { errors: [ { message, status: statusCode } ] }, extraHeaders)
}

function escapeHtml(value) {
  return String(value).replace(HTML_UNSAFE, (char) => HTML_ESCAPES[char])
}

function htmlResponse(statusCode, title, message, contactEmail = "") {
  const contact = contactEmail
    ? `\n    <p>Error, please contact the site owner at <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>.</p>`
    : ""
  const body = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    body { align-items: center; background: #f7f7f7; color: #202020; display: flex; font-family: system-ui, sans-serif; justify-content: center; margin: 0; min-height: 100vh; padding: 24px; }
    main { background: #fff; border: 1px solid #ddd; border-radius: 8px; max-width: 420px; padding: 32px; width: 100%; }
    h1 { font-size: 1.5rem; margin: 0 0 12px; }
    p { line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>${contact}
  </main>
</body>
</html>
`

  return new Response(body, {
    status: statusCode,
    headers: {
      "Content-Type": HTML_TYPE,
      "Content-Length": String(byteLength(body)),
      "Cache-Control": "no-store"
    }
  })
}

function assetResponse(contentType, body, cacheControl) {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(byteLength(body)),
      "Cache-Control": cacheControl
    }
  })
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin"
  }
}

function isOriginAllowed(origin, host, allowedOrigins) {
  if (allowedOrigins.includes(origin)) {
    return true
  }

  return host ? origin === `http://${host}` || origin === `https://${host}` : false
}

async function readBody(request) {
  if (!request.body) {
    return ""
  }

  const reader = request.body.getReader()
  const chunks = []
  let size = 0

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) {
        break
      }

      size += value.byteLength

      if (size > MAX_BODY_BYTES) {
        await reader.cancel()
        throw new InputError(BODY_TOO_LARGE)
      }

      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const bytes = new Uint8Array(size)
  let offset = 0

  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  return decoder.decode(bytes)
}

function parsePayload(contentType, text) {
  const type = (contentType || "").split(";")[0].trim().toLowerCase()

  if (!text) {
    throw new InputError("A JSON body with an email and a label is required.")
  }

  if (type === "application/json") {
    try {
      return JSON.parse(text)
    } catch {
      throw new InputError("Request body must be valid JSON.")
    }
  }

  if (type === "application/x-www-form-urlencoded") {
    return Object.fromEntries(new URLSearchParams(text))
  }

  throw new InputError("Send application/json or application/x-www-form-urlencoded.")
}

function statusForError(err) {
  if (err instanceof InputError) {
    return 400
  }

  if (err instanceof GhostError) {
    return 502
  }

  return 500
}

function messageForError(err) {
  if (err instanceof InputError || err instanceof GhostError) {
    return err.message
  }

  return "Could not label this member. Please try again."
}

function normalizeBasePath(basePath) {
  const value = String(basePath || "").trim()

  if (!value || value === "/") {
    return ""
  }

  const withLeading = value.startsWith("/") ? value : `/${value}`
  const withoutTrailing = withLeading.replace(TRAILING_SLASHES, "")

  return withoutTrailing === "" ? "" : withoutTrailing
}

function stripBasePath(pathname, basePath) {
  if (!basePath) {
    return pathname
  }

  if (pathname === basePath) {
    return "/"
  }

  if (pathname.startsWith(`${basePath}/`)) {
    return pathname.slice(basePath.length)
  }

  return null
}

export function createApp({
  ghost,
  corsOrigins,
  allowedLabels,
  assets,
  basePath = "",
  siteOwnerEmail = "email@example.com"
}) {
  const allowedOrigins = corsOrigins || []
  const prefix = normalizeBasePath(basePath)

  return async function handleRequest(request) {
    const origin = request.headers.get("origin") || ""
    const host = request.headers.get("host") || ""
    const originAllowed = !origin || isOriginAllowed(origin, host, allowedOrigins)
    const headers = origin && originAllowed ? corsHeaders(origin) : {}
    const url = new URL(request.url)
    const pathname = stripBasePath(url.pathname, prefix)

    if (!originAllowed) {
      return errorResponse(403, "Origin is not allowed.")
    }

    if (pathname === null) {
      return errorResponse(404, "Not found.")
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers })
    }

    if (pathname === "/health" && request.method === "GET") {
      return jsonResponse(200, { ok: true }, headers)
    }

    if (pathname === "/card.js" && request.method === "GET") {
      return assetResponse(JS_TYPE, assets.cardScript, "public, max-age=300")
    }

    if (pathname === "/embed/preview" && request.method === "GET") {
      return assetResponse(HTML_TYPE, assets.previewPage, "no-store")
    }

    if (pathname === "/embed-preview.css" && request.method === "GET") {
      return assetResponse(CSS_TYPE, assets.previewCss, "no-store")
    }

    if (pathname === "/rsvp/confirm" && request.method === "GET") {
      const params = url.searchParams
      const wantsJson = (request.headers.get("accept") || "").includes("application/json")

      try {
        const result = await confirmRsvp(
          ghost,
          {
            email: params.get("email"),
            uuid: params.get("uuid"),
            label: params.get("label")
          },
          { allowedLabels }
        )

        if (wantsJson) {
          return jsonResponse(200, result, headers)
        }

        if (result.status === "already-confirmed") {
          return htmlResponse(200, "RSVP already confirmed", `You're already confirmed with the ${result.label} label.`)
        }

        return htmlResponse(200, "RSVP confirmed", `Thanks — you're now confirmed with the ${result.label} label.`)
      } catch (err) {
        if (!(err instanceof InputError) && !(err instanceof GhostError)) {
          console.error("[label-service] unexpected error", err)
        }

        if (wantsJson) {
          return errorResponse(statusForError(err), messageForError(err), headers)
        }

        return htmlResponse(statusForError(err), "Couldn't confirm RSVP", messageForError(err), siteOwnerEmail)
      }
    }

    if (pathname === "/api/label" && request.method === "POST") {
      try {
        const text = await readBody(request)
        const payload = parsePayload(request.headers.get("content-type"), text)
        const result = await labelMember(ghost, payload, { allowedLabels })

        return jsonResponse(200, result, headers)
      } catch (err) {
        if (!(err instanceof InputError) && !(err instanceof GhostError)) {
          console.error("[label-service] unexpected error", err)
        }

        return errorResponse(statusForError(err), messageForError(err), headers)
      }
    }

    return errorResponse(404, "Not found.")
  }
}
