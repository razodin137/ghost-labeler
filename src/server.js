import { readFileSync } from "node:fs"
import http from "node:http"
import { GhostError } from "./ghost.js"
import { InputError, labelMember } from "./label-member.js"

const MAX_BODY_BYTES = 16 * 1024
const JSON_TYPE = "application/json; charset=utf-8"
const JS_TYPE = "application/javascript; charset=utf-8"
const HTML_TYPE = "text/html; charset=utf-8"
const CSS_TYPE = "text/css; charset=utf-8"
const CARD_SCRIPT = readFileSync(new URL("../public/card.js", import.meta.url), "utf8")
const PREVIEW_PAGE = readFileSync(new URL("../public/embed-preview.html", import.meta.url), "utf8")
const PREVIEW_CSS = readFileSync(new URL("../public/embed-preview.css", import.meta.url), "utf8")

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)

  res.writeHead(statusCode, {
    "Content-Type": JSON_TYPE,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders
  })
  res.end(body)
}

function sendError(res, statusCode, message, extraHeaders = {}) {
  sendJson(res, statusCode, { errors: [ { message, status: statusCode } ] }, extraHeaders)
}

function sendAsset(res, contentType, body, cacheControl) {
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": cacheControl
  })
  res.end(body)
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

async function readBody(req) {
  const chunks = []
  let size = 0

  for await (const chunk of req) {
    size += chunk.length

    if (size > MAX_BODY_BYTES) {
      throw new InputError("Request body is too large.")
    }

    chunks.push(chunk)
  }

  return Buffer.concat(chunks).toString("utf8")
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

export function createServer({ ghost, corsOrigins, allowedLabels }) {
  const allowedOrigins = corsOrigins || []

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin || ""
    const host = req.headers.host || ""
    const originAllowed = !origin || isOriginAllowed(origin, host, allowedOrigins)
    const headers = origin && originAllowed ? corsHeaders(origin) : {}
    const { pathname } = new URL(req.url || "/", "http://localhost")

    if (!originAllowed) {
      sendError(res, 403, "Origin is not allowed.")
      return
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, headers)
      res.end()
      return
    }

    if (pathname === "/health" && req.method === "GET") {
      sendJson(res, 200, { ok: true }, headers)
      return
    }

    if (pathname === "/card.js" && req.method === "GET") {
      sendAsset(res, JS_TYPE, CARD_SCRIPT, "public, max-age=300")
      return
    }

    if (pathname === "/embed/preview" && req.method === "GET") {
      sendAsset(res, HTML_TYPE, PREVIEW_PAGE, "no-store")
      return
    }

    if (pathname === "/embed-preview.css" && req.method === "GET") {
      sendAsset(res, CSS_TYPE, PREVIEW_CSS, "no-store")
      return
    }

    if (pathname === "/api/label" && req.method === "POST") {
      try {
        const text = await readBody(req)
        const payload = parsePayload(req.headers["content-type"], text)
        const result = await labelMember(ghost, payload, { allowedLabels })

        sendJson(res, 200, result, headers)
      } catch (err) {
        sendError(res, statusForError(err), messageForError(err), headers)

        if (!(err instanceof InputError) && !(err instanceof GhostError)) {
          console.error("[label-service] unexpected error", err)
        }
      }

      return
    }

    sendError(res, 404, "Not found.")
  })
}
