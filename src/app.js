import { GhostError } from "./ghost.js"
import { InputError, labelMember } from "./label-member.js"

const MAX_BODY_BYTES = 16 * 1024
const JSON_TYPE = "application/json; charset=utf-8"
const JS_TYPE = "application/javascript; charset=utf-8"
const HTML_TYPE = "text/html; charset=utf-8"
const CSS_TYPE = "text/css; charset=utf-8"
const BODY_TOO_LARGE = "Request body is too large."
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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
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

export function createApp({ ghost, corsOrigins, allowedLabels, assets }) {
  const allowedOrigins = corsOrigins || []

  return async function handleRequest(request) {
    const origin = request.headers.get("origin") || ""
    const host = request.headers.get("host") || ""
    const originAllowed = !origin || isOriginAllowed(origin, host, allowedOrigins)
    const headers = origin && originAllowed ? corsHeaders(origin) : {}
    const { pathname } = new URL(request.url)

    if (!originAllowed) {
      return errorResponse(403, "Origin is not allowed.")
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
