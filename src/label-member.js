import { GhostError } from "./ghost.js"

const MAX_LABEL_LENGTH = 191
const MAX_LABELS_PER_REQUEST = 10
const MAX_EMAIL_LENGTH = 254
const CONFIRM_SUFFIX = "-rsvp-confirmed"
const LINK_SPACES = / /g
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GHOST_PREVIEW_UUID = "00000000-0000-4000-8000-000000000000"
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

function normalizeUuid(rawUuid) {
  if (typeof rawUuid !== "string" || !UUID_PATTERN.test(rawUuid.trim())) {
    throw new InputError("This RSVP confirmation link is invalid.")
  }

  return rawUuid.trim().toLowerCase()
}

function normalizeEventLabel(rawEvent, allowedLabels) {
  if (typeof rawEvent !== "string" || !rawEvent.trim()) {
    throw new InputError("An event label is required.")
  }

  const eventLabel = rawEvent.trim()

  if (eventLabel.length > MAX_LABEL_LENGTH) {
    throw new InputError(`Each label must be ${MAX_LABEL_LENGTH} characters or fewer.`)
  }

  const confirmLabel = `${eventLabel}${CONFIRM_SUFFIX}`

  if (confirmLabel.length > MAX_LABEL_LENGTH) {
    throw new InputError(`Each label must be ${MAX_LABEL_LENGTH} characters or fewer.`)
  }

  const allowed = new Set(
    (Array.isArray(allowedLabels) ? allowedLabels : [])
      .filter((label) => typeof label === "string")
      .map((label) => label.trim().toLowerCase())
      .filter(Boolean)
  )

  if (
    allowed.size > 0 &&
    !allowed.has(eventLabel.toLowerCase()) &&
    !allowed.has(confirmLabel.toLowerCase())
  ) {
    throw new InputError(`Label "${eventLabel}" is not allowed.`)
  }

  return { eventLabel, confirmLabel }
}

function normalizeLinkEmail(rawEmail) {
  if (rawEmail === undefined || rawEmail === null) {
    return null
  }

  if (typeof rawEmail !== "string") {
    throw new InputError("An email address is required.")
  }

  const value = rawEmail.trim()

  if (!value) {
    return null
  }

  return normalizeEmail(value.replace(LINK_SPACES, "+"))
}

export async function confirmRsvp(ghost, payload, { allowedLabels = [] } = {}) {
  const uuid = normalizeUuid(payload ? payload.uuid : undefined)

  if (uuid === GHOST_PREVIEW_UUID) {
    throw new InputError(
      "This link came from a Ghost email preview or test email. It uses a placeholder member and cannot confirm a real RSVP."
    )
  }
  const { eventLabel, confirmLabel } = normalizeEventLabel(
    payload ? payload.event : undefined,
    allowedLabels
  )
  const email = normalizeLinkEmail(payload ? payload.email : undefined)
  const member = await ghost.findMemberByUuid(uuid)

  if (!member) {
    throw new InputError("This RSVP confirmation link is invalid.")
  }

  if (email && String(member.email || "").toLowerCase() !== email.toLowerCase()) {
    throw new InputError("This RSVP confirmation link is invalid.")
  }

  const existingLabels = Array.isArray(member.labels) ? member.labels : []
  const existingNames = new Set(
    existingLabels.map((label) => String(label.name || "").trim().toLowerCase())
  )

  if (!existingNames.has(eventLabel.toLowerCase())) {
    throw new InputError(`No RSVP was found for ${eventLabel}.`)
  }

  const result = await labelExistingMember(ghost, member, [ confirmLabel ])

  return {
    ok: true,
    status: result.status === "labeled" ? "confirmed" : "already-confirmed",
    event: eventLabel,
    label: confirmLabel,
    member: result.member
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
