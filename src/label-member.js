import { GhostError } from "./ghost.js"

const MAX_LABEL_LENGTH = 191
const MAX_LABELS_PER_REQUEST = 10
const MAX_EMAIL_LENGTH = 254
// Same shape the theme uses, tightened to characters Ghost accepts without quoting.
const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

export class InputError extends Error {
  constructor(message) {
    super(message)
    this.name = "InputError"
  }
}

export function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== "string") {
    throw new InputError("An email address is required.")
  }

  const email = rawEmail.trim()

  if (!email) {
    throw new InputError("An email address is required.")
  }

  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    throw new InputError("Please enter a valid email address.")
  }

  return email
}

export function normalizeLabels(input, allowedLabels = []) {
  if (!input || typeof input !== "object") {
    throw new InputError("A label is required.")
  }

  const raw = []

  if (input.label !== undefined) {
    raw.push(input.label)
  }

  if (input.labels !== undefined) {
    if (!Array.isArray(input.labels)) {
      throw new InputError("labels must be an array of strings.")
    }

    raw.push(...input.labels)
  }

  if (raw.length === 0) {
    throw new InputError("A label is required.")
  }

  const labels = []
  const seen = new Set()
  const allowed = new Set(
    (Array.isArray(allowedLabels) ? allowedLabels : [])
      .filter((label) => typeof label === "string")
      .map((label) => label.trim().toLowerCase())
      .filter(Boolean)
  )

  for (const value of raw) {
    if (typeof value !== "string") {
      throw new InputError("Each label must be a string.")
    }

    const label = value.trim()

    if (!label) {
      throw new InputError("A label is required.")
    }

    if (label.length > MAX_LABEL_LENGTH) {
      throw new InputError(`Each label must be ${MAX_LABEL_LENGTH} characters or fewer.`)
    }

    const key = label.toLowerCase()

    if (allowed.size > 0 && !allowed.has(key)) {
      throw new InputError(`Label "${label}" is not allowed.`)
    }

    if (!seen.has(key)) {
      seen.add(key)
      labels.push(label)
    }
  }

  if (labels.length > MAX_LABELS_PER_REQUEST) {
    throw new InputError(`At most ${MAX_LABELS_PER_REQUEST} labels can be added at once.`)
  }

  return labels
}

function memberSummary(member) {
  const labels = member && Array.isArray(member.labels) ? member.labels : []

  return {
    id: member ? member.id : null,
    email: member ? member.email : null,
    labels: labels.map((label) => label.name)
  }
}

function isDuplicateMemberError(err) {
  return (
    err instanceof GhostError &&
    err.upstreamStatus === 422 &&
    typeof err.message === "string" &&
    err.message.toLowerCase().includes("already exists")
  )
}

async function labelExistingMember(ghost, member, labels) {
  const existingLabels = Array.isArray(member.labels) ? member.labels : []
  const existingNames = new Set(
    existingLabels.map((label) => String(label.name || "").trim().toLowerCase())
  )
  const missing = labels.filter((label) => !existingNames.has(label.toLowerCase()))

  if (missing.length === 0) {
    return {
      ok: true,
      status: "already-labeled",
      member: memberSummary(member)
    }
  }

  const nextLabels = [
    ...existingLabels.map((label) => ({ id: label.id, name: label.name })),
    ...missing.map((name) => ({ name }))
  ]
  const updated = await ghost.updateMemberLabels(member.id, nextLabels)

  return {
    ok: true,
    status: "labeled",
    member: memberSummary(updated)
  }
}

export async function labelMember(ghost, payload, { allowedLabels = [] } = {}) {
  const email = normalizeEmail(payload ? payload.email : undefined)
  const labels = normalizeLabels(payload, allowedLabels)
  const member = await ghost.findMemberByEmail(email)

  if (member) {
    return labelExistingMember(ghost, member, labels)
  }

  try {
    const created = await ghost.createMember(email, labels)

    return {
      ok: true,
      status: "created",
      member: memberSummary(created)
    }
  } catch (err) {
    if (!isDuplicateMemberError(err)) {
      throw err
    }

    const racedMember = await ghost.findMemberByEmail(email)

    if (!racedMember) {
      throw err
    }

    return labelExistingMember(ghost, racedMember, labels)
  }
}
