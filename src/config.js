const TRAILING_SLASHES = /\/+$/
const HEX_SECRET = /^[0-9a-f]+$/i
const TENANT_ID = /^[a-z0-9][a-z0-9_-]*$/i
const DEFAULT_SITE_OWNER_EMAIL = "email@example.com"
const SITE_OWNER_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseAdminKey(adminKey, name) {
  const value = (adminKey || "").trim()
  const separator = value.indexOf(":")
  const keyId = separator === -1 ? "" : value.slice(0, separator).trim()
  const secret = separator === -1 ? "" : value.slice(separator + 1).trim()

  if (!keyId || !secret) {
    throw new Error(`${name} must be set to '<key id>:<secret>' from a Ghost custom integration`)
  }

  if (!HEX_SECRET.test(secret) || secret.length % 2 !== 0) {
    throw new Error(`${name} secret must be a hex string`)
  }

  return { keyId, secret }
}

export function loadConfig(env = process.env) {
  const ghostUrl = (env.GHOST_URL || "http://localhost:2368").replace(TRAILING_SLASHES, "")
  const { keyId, secret } = parseAdminKey(env.GHOST_ADMIN_API_KEY, "GHOST_ADMIN_API_KEY")

  const port = Number(env.PORT || 3000)

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535")
  }

  const host = env.HOST || "127.0.0.1"
  const configuredOrigins = (env.CORS_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)

  return {
    ghostUrl,
    keyId,
    secret,
    host,
    port,
    corsOrigins: configuredOrigins.length > 0 ? configuredOrigins : defaultOrigins(ghostUrl),
    allowedLabels: parseAllowedLabels(env.ALLOWED_LABELS),
    siteOwnerEmail: parseSiteOwnerEmail(env.SITE_OWNER_EMAIL, "SITE_OWNER_EMAIL")
  }
}

export function loadTenantConfig(env = process.env) {
  const raw = (env.TENANTS || "").trim()

  if (!raw) {
    return null
  }

  let data

  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error("TENANTS must be a JSON object keyed by tenant id")
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("TENANTS must be a JSON object keyed by tenant id")
  }

  const keys = env.TENANT_ADMIN_KEYS ? parseJsonObject(env.TENANT_ADMIN_KEYS, "TENANT_ADMIN_KEYS") : {}
  const tenants = []
  const usedPaths = new Set()
  const usedHosts = new Set()

  for (const [ rawId, value ] of Object.entries(data)) {
    const id = rawId.trim().toLowerCase()

    if (!TENANT_ID.test(id)) {
      throw new Error(`TENANTS id "${rawId}" must use only letters, numbers, dashes, or underscores`)
    }

    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`TENANTS entry "${id}" must be an object`)
    }

    const ghostUrl = normalizeTenantGhostUrl(value.ghostUrl, id)
    const adminKey = value.adminKey || value.GHOST_ADMIN_API_KEY || keys[id]
    const { keyId, secret } = parseAdminKey(adminKey, `TENANTS entry "${id}" Admin API key`)
    const corsOrigins = parseOrigins(value.corsOrigins, ghostUrl)
    const allowedLabels = parseAllowedLabels(value.allowedLabels)
    const hosts = parseHosts(value.hosts, id)
    const path = String(value.path || id).trim().toLowerCase()
    const siteOwnerEmail = parseSiteOwnerEmail(
      value.siteOwnerEmail ?? env.SITE_OWNER_EMAIL,
      `TENANTS entry "${id}" siteOwnerEmail`
    )

    if (!TENANT_ID.test(path)) {
      throw new Error(`TENANTS entry "${id}" path must use only letters, numbers, dashes, or underscores`)
    }

    if (usedPaths.has(path)) {
      throw new Error(`TENANTS path "${path}" is used by more than one tenant`)
    }

    for (const host of hosts) {
      if (usedHosts.has(host)) {
        throw new Error(`TENANTS host "${host}" is used by more than one tenant`)
      }

      usedHosts.add(host)
    }

    usedPaths.add(path)
    tenants.push({
      id,
      path,
      ghostUrl,
      keyId,
      secret,
      corsOrigins,
      allowedLabels,
      hosts,
      siteOwnerEmail
    })
  }

  if (tenants.length === 0) {
    throw new Error("TENANTS must define at least one tenant")
  }

  return tenants
}

function parseJsonObject(raw, name) {
  let parsed

  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`${name} must be a JSON object`)
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${name} must be a JSON object`)
  }

  return parsed
}

function normalizeTenantGhostUrl(raw, id) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error(`TENANTS entry "${id}" requires ghostUrl`)
  }

  const value = raw.trim().replace(TRAILING_SLASHES, "")
  let url

  try {
    url = new URL(value)
  } catch {
    throw new Error(`TENANTS entry "${id}" ghostUrl must be a valid URL`)
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`TENANTS entry "${id}" ghostUrl must use http or https`)
  }

  return value
}

function parseOrigins(raw, ghostUrl) {
  let list = []

  if (Array.isArray(raw)) {
    list = raw
  } else if (typeof raw === "string") {
    list = raw.split(",")
  }

  const origins = list
    .filter((value) => typeof value === "string")
    .map((value) => value.trim().replace(TRAILING_SLASHES, ""))
    .filter(Boolean)

  return origins.length > 0 ? origins : defaultOrigins(ghostUrl)
}

function parseHosts(raw, id) {
  if (raw === undefined || raw === null) {
    return []
  }

  const list = Array.isArray(raw) ? raw : [ raw ]
  const hosts = []

  for (const item of list) {
    if (typeof item !== "string" || !item.trim()) {
      throw new Error(`TENANTS entry "${id}" hosts must be a list of hostnames`)
    }

    const host = item.trim().toLowerCase()

    if (host.includes("://") || host.includes("/")) {
      throw new Error(`TENANTS entry "${id}" host "${item}" must be a hostname without scheme or path`)
    }

    hosts.push(host)
  }

  return hosts
}

function parseAllowedLabels(raw) {
  if (Array.isArray(raw)) {
    if (raw.some((item) => typeof item !== "string")) {
      throw new Error("ALLOWED_LABELS must be a JSON array of strings or a comma-separated list")
    }

    return raw.map((item) => item.trim()).filter(Boolean)
  }

  const value = typeof raw === "string" ? raw.trim() : ""

  if (!value) {
    return []
  }

  if (value.startsWith("[")) {
    let parsed

    try {
      parsed = JSON.parse(value)
    } catch {
      throw new Error("ALLOWED_LABELS must be a JSON array or a comma-separated list")
    }

    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
      throw new Error("ALLOWED_LABELS must be a JSON array of strings or a comma-separated list")
    }

    return parsed.map((item) => item.trim()).filter(Boolean)
  }

  return value.split(",").map((item) => item.trim()).filter(Boolean)
}

function parseSiteOwnerEmail(raw, name) {
  const value = typeof raw === "string" ? raw.trim() : ""

  if (!value) {
    return DEFAULT_SITE_OWNER_EMAIL
  }

  if (!SITE_OWNER_EMAIL_PATTERN.test(value)) {
    throw new Error(`${name} must be a valid email address`)
  }

  return value
}

function defaultOrigins(ghostUrl) {
  const { origin } = new URL(ghostUrl)
  const origins = [ origin ]
  const alternateHost = origin.includes("://localhost")
    ? origin.replace("://localhost", "://127.0.0.1")
    : origin.replace("://127.0.0.1", "://localhost")

  if (alternateHost !== origin) {
    origins.push(alternateHost)
  }

  return origins
}
