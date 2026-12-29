import crypto from "node:crypto"

const TOKEN_TIMEOUT_MS = 10000
const TOKEN_LIFETIME_SECONDS = 300
const TRAILING_SLASHES = /\/+$/
const BACKSLASHES = /\\/g
const SINGLE_QUOTES = /'/g
const UPPERCASE_ASCII = /[A-Z]/g

export class GhostError extends Error {
  constructor(message, { upstreamStatus = null, code = null } = {}) {
    super(message)
    this.name = "GhostError"
    this.upstreamStatus = upstreamStatus
    this.code = code
  }
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url")
}

export function createAdminToken(keyId, secret, now = Math.floor(Date.now() / 1000)) {
  const header = encodeJson({ alg: "HS256", typ: "JWT", kid: keyId })
  const payload = encodeJson({ iat: now, exp: now + TOKEN_LIFETIME_SECONDS, aud: "/admin/" })
  const signature = crypto
    .createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`${header}.${payload}`)
    .digest("base64url")

  return `${header}.${payload}.${signature}`
}

function escapeFilterValue(value) {
  return value.replace(BACKSLASHES, "\\\\").replace(SINGLE_QUOTES, "\\'")
}

function asciiLower(value) {
  return value.replace(UPPERCASE_ASCII, (letter) => letter.toLowerCase())
}

function readMember(payload) {
  return payload && Array.isArray(payload.members) && payload.members[0] ? payload.members[0] : null
}

export function createGhostClient({ url, keyId, secret, fetchImpl = fetch }) {
  const baseUrl = url.replace(TRAILING_SLASHES, "")

  async function request(path, { method = "GET", body, query } = {}) {
    const search = query ? `?${new URLSearchParams(query).toString()}` : ""
    const headers = {
      Authorization: `Ghost ${createAdminToken(keyId, secret)}`,
      Accept: "application/json"
    }

    if (body !== undefined) {
      headers["Content-Type"] = "application/json"
    }

    let response

    try {
      response = await fetchImpl(`${baseUrl}/ghost/api/admin${path}${search}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS)
      })
    } catch (err) {
      throw new GhostError(`Ghost is unreachable: ${err.message}`, { code: "GHOST_UNREACHABLE" })
    }

    const text = await response.text()
    let payload = null

    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = null
      }
    }

    if (!response.ok) {
      const error = payload && Array.isArray(payload.errors) ? payload.errors[0] : null
      throw new GhostError(error && error.message ? error.message : `Ghost responded with ${response.status}`, {
        upstreamStatus: response.status,
        code: error && error.code ? error.code : null
      })
    }

    return payload
  }

  async function findMemberByEmail(email) {
    const exact = readMember(
      await request("/members/", {
        query: {
          filter: `email:'${escapeFilterValue(email)}'`,
          include: "labels",
          limit: "1"
        }
      })
    )

    if (exact) {
      return exact
    }

    const candidates = await request("/members/", {
      query: {
        search: email,
        include: "labels",
        limit: "20"
      }
    })

    if (!candidates || !Array.isArray(candidates.members)) {
      return null
    }

    const wanted = asciiLower(email)

    return (
      candidates.members.find(
        (member) => typeof member.email === "string" && asciiLower(member.email) === wanted
      ) || null
    )
  }

  async function createMember(email, labels) {
    const payload = await request("/members/", {
      method: "POST",
      query: { include: "labels" },
      body: {
        members: [
          {
            email,
            labels: labels.map((name) => ({ name }))
          }
        ]
      }
    })

    return readMember(payload)
  }

  async function updateMemberLabels(memberId, labels) {
    const payload = await request(`/members/${encodeURIComponent(memberId)}/`, {
      method: "PUT",
      query: { include: "labels" },
      body: {
        members: [ { labels } ]
      }
    })

    return readMember(payload)
  }

  return {
    findMemberByEmail,
    createMember,
    updateMemberLabels
  }
}
