import { createApp } from "./app.js"

const TENANT_PATH_PREFIX = /^\/t\/([^/]+)(?:\/|$)/

function notFoundResponse() {
  const body = JSON.stringify({ errors: [ { message: "Not found.", status: 404 } ] })

  return new Response(body, {
    status: 404,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(body.length),
      "Cache-Control": "no-store"
    }
  })
}

function hostnameFromHost(host) {
  return String(host || "").trim().toLowerCase().split(":")[0]
}

export function createTenantRouter({ tenants, assets, createGhostClient }) {
  const hostApps = new Map()
  const pathApps = new Map()
  const byHost = new Map()
  const byPath = new Map()

  for (const tenant of tenants) {
    const ghost = createGhostClient({
      url: tenant.ghostUrl,
      keyId: tenant.keyId,
      secret: tenant.secret
    })
    const options = {
      ghost,
      corsOrigins: tenant.corsOrigins,
      allowedLabels: tenant.allowedLabels,
      assets,
      siteOwnerEmail: tenant.siteOwnerEmail
    }

    hostApps.set(tenant.id, createApp(options))
    pathApps.set(tenant.id, createApp({ ...options, basePath: `/t/${tenant.path}` }))
    byPath.set(tenant.path.toLowerCase(), tenant.id)

    for (const host of tenant.hosts) {
      byHost.set(host, tenant.id)
    }
  }

  return async function handleRequest(request) {
    const url = new URL(request.url)
    const pathMatch = url.pathname.match(TENANT_PATH_PREFIX)

    if (pathMatch) {
      let pathId

      try {
        pathId = decodeURIComponent(pathMatch[1]).toLowerCase()
      } catch {
        return notFoundResponse()
      }

      const tenantId = byPath.get(pathId)

      if (!tenantId) {
        return notFoundResponse()
      }

      return pathApps.get(tenantId)(request)
    }

    const hostname = hostnameFromHost(request.headers.get("host"))
    const tenantId = byHost.get(hostname)

    if (!tenantId) {
      return notFoundResponse()
    }

    return hostApps.get(tenantId)(request)
  }
}
