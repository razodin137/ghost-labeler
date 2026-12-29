const TRAILING_SLASHES = /\/+$/
const HEX_SECRET = /^[0-9a-f]+$/i

export function loadConfig(env = process.env) {
  const ghostUrl = (env.GHOST_URL || "http://localhost:2368").replace(TRAILING_SLASHES, "")
  const adminKey = (env.GHOST_ADMIN_API_KEY || "").trim()
  const separator = adminKey.indexOf(":")
  const keyId = separator === -1 ? "" : adminKey.slice(0, separator).trim()
  const secret = separator === -1 ? "" : adminKey.slice(separator + 1).trim()

  if (!keyId || !secret) {
    throw new Error("GHOST_ADMIN_API_KEY must be set to '<key id>:<secret>' from a Ghost custom integration")
  }

  if (!HEX_SECRET.test(secret) || secret.length % 2 !== 0) {
    throw new Error("GHOST_ADMIN_API_KEY secret must be a hex string")
  }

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
    allowedLabels: parseAllowedLabels(env.ALLOWED_LABELS)
  }
}

function parseAllowedLabels(raw) {
  const value = (raw || "").trim()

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
