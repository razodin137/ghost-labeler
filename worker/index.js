import { createApp } from "../src/app.js"
import { loadConfig } from "../src/config.js"
import { createGhostClient } from "../src/ghost.js"
import cardScript from "../public/card.js?raw"
import previewPage from "../public/embed-preview.html"
import previewCss from "../public/embed-preview.css?raw"

const assets = { cardScript, previewPage, previewCss }

let cachedEnv = null
let cachedApp = null

function appFor(env) {
  if (cachedApp && cachedEnv === env) {
    return cachedApp
  }

  const config = loadConfig(env)
  const ghost = createGhostClient({
    url: config.ghostUrl,
    keyId: config.keyId,
    secret: config.secret
  })

  cachedEnv = env
  cachedApp = createApp({
    ghost,
    corsOrigins: config.corsOrigins,
    allowedLabels: config.allowedLabels,
    assets
  })

  return cachedApp
}

export default {
  async fetch(request, env) {
    try {
      return await appFor(env)(request)
    } catch (err) {
      console.error("[label-service] worker request failed", err)

      return new Response(
        JSON.stringify({
          errors: [ { message: "Label service is misconfigured.", status: 500 } ]
        }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      )
    }
  }
}
