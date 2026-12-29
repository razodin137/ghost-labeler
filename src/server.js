import { readFileSync } from "node:fs"
import http from "node:http"
import { Readable } from "node:stream"
import { createApp } from "./app.js"

const CARD_SCRIPT = readFileSync(new URL("../public/card.js", import.meta.url), "utf8")
const PREVIEW_PAGE = readFileSync(new URL("../public/embed-preview.html", import.meta.url), "utf8")
const PREVIEW_CSS = readFileSync(new URL("../public/embed-preview.css", import.meta.url), "utf8")
const assets = {
  cardScript: CARD_SCRIPT,
  previewPage: PREVIEW_PAGE,
  previewCss: PREVIEW_CSS
}

function toRequest(req) {
  const host = req.headers.host || "localhost"
  const headers = new Headers()

  for (const [ name, value ] of Object.entries(req.headers)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        for (const item of value) {
          headers.append(name, item)
        }
      } else {
        headers.set(name, value)
      }
    }
  }

  const init = {
    method: req.method || "GET",
    headers
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = Readable.toWeb(req)
    init.duplex = "half"
  }

  return new Request(new URL(req.url || "/", `http://${host}`), init)
}

export function createServer({ ghost, corsOrigins, allowedLabels, siteOwnerEmail }) {
  const handleRequest = createApp({ ghost, corsOrigins, allowedLabels, assets, siteOwnerEmail })

  return http.createServer(async (req, res) => {
    try {
      const request = toRequest(req)
      const response = await handleRequest(request)
      const headers = {}

      response.headers.forEach((value, name) => {
        headers[name] = value
      })

      res.writeHead(response.status, headers)
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch (err) {
      console.error("[label-service] request failed", err)

      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" })
      }

      res.end(
        JSON.stringify({
          errors: [ { message: "Could not label this member. Please try again.", status: 500 } ]
        })
      )
    }
  })
}
