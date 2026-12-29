import { createApp } from "../src/app.js"
import { loadConfig, loadTenantConfig } from "../src/config.js"
import { GhostError, createGhostClient } from "../src/ghost.js"
import { createTenantRouter } from "../src/tenants.js"
import cardScript from "../public/card.js?raw"
import previewPage from "../public/embed-preview.html"
import previewCss from "../public/embed-preview.css?raw"

const assets = { cardScript, previewPage, previewCss }

let cachedEnv = null
let cachedApp = null

function misconfiguredGhost(message) {
  const fail = async () => {
    throw new GhostError(message, { code: "MISCONFIGURED" })
  }

  return {
    findMemberByEmail: fail,
    findMemberByUuid: fail,
    createMember: fail,
    updateMemberLabels: fail
  }
}

function appFor(env) {
  if (cachedApp && cachedEnv === env) {
    return cachedApp
  }

  try {
    const tenants = loadTenantConfig(env)

    if (tenants) {
      const router = createTenantRouter({ tenants, assets, createGhostClient })

      cachedEnv = env
      cachedApp = router
      return router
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
      assets,
      siteOwnerEmail: config.siteOwnerEmail
    })

    return cachedApp
  } catch (err) {
    console.error("[label-service] worker is not configured", err)

    return createApp({
      ghost: misconfiguredGhost("Label service is not configured yet."),
      corsOrigins: [],
      allowedLabels: [],
      assets
    })
  }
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
