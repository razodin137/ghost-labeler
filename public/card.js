(function () {
  "use strict"

  if (window.ghostLabelCardLoaded) {
    return
  }

  window.ghostLabelCardLoaded = true

  const STYLE_ID = "ghost-label-card-styles"
  const DEFAULT_EYEBROW = "Sign up"
  const DEFAULT_TITLE = "Join the list"
  const DEFAULT_TEXT = "Enter your email and we'll add you to the list."
  const DEFAULT_BUTTON = "Sign up"
  const STYLES = `
    .glc-card {
      --glc-accent: #ff1a75;
      box-sizing: border-box;
      margin: 32px 0;
      padding: 28px;
      color: #15171a;
      font-family: inherit;
      font-size: 16px;
      line-height: 1.5;
      text-align: left;
      background: #fff5f9;
      border: 1px solid rgba(255, 26, 117, 0.35);
      border-top: 6px solid var(--glc-accent);
      border-radius: 6px;
    }

    .glc-card * {
      box-sizing: border-box;
    }

    .glc-eyebrow {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--glc-accent);
    }

    .glc-title {
      margin: 0 0 8px;
      font-size: 24px;
      font-weight: 800;
      line-height: 1.2;
      color: #15171a;
    }

    .glc-text {
      margin: 0 0 20px;
      font-size: 15px;
      line-height: 1.6;
      color: #555;
    }

    .glc-label {
      display: block;
      margin-bottom: 6px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--glc-accent);
    }

    .glc-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .glc-input {
      flex: 1 1 240px;
      min-width: 0;
      padding: 12px 16px;
      font: inherit;
      font-size: 15px;
      color: #15171a;
      background: #fff;
      border: 1px solid #d9d9d9;
      border-radius: 999px;
      outline: none;
    }

    .glc-input:focus {
      border-color: var(--glc-accent);
      box-shadow: 0 0 0 3px rgba(255, 26, 117, 0.15);
    }

    .glc-button {
      padding: 12px 24px;
      font: inherit;
      font-size: 15px;
      font-weight: 700;
      color: #fff;
      cursor: pointer;
      background: var(--glc-accent);
      border: 2px solid var(--glc-accent);
      border-radius: 999px;
      transition: opacity 0.25s ease;
    }

    .glc-button:hover {
      opacity: 0.88;
    }

    .glc-button:disabled {
      cursor: wait;
      opacity: 0.6;
    }

    .glc-status {
      margin: 12px 0 0;
      font-size: 14px;
      font-weight: 700;
      line-height: 1.5;
      color: var(--glc-accent);
    }

    .glc-status[data-state="error"] {
      color: #b00020;
    }

    @media (max-width: 600px) {
      .glc-card {
        padding: 22px;
      }

      .glc-title {
        font-size: 21px;
      }
    }
  `

  const scriptElement = document.currentScript
  const scriptSource = scriptElement ? scriptElement.src : ""
  const scriptEndpoint =
    scriptElement && scriptElement.dataset.endpoint ? scriptElement.dataset.endpoint.trim() : ""
  const defaultEndpoint = scriptSource ? new URL("api/label", scriptSource).href : "/api/label"
  let nextEmailId = 1

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) {
      return
    }

    const style = document.createElement("style")
    style.id = STYLE_ID
    style.textContent = STYLES
    document.head.appendChild(style)
  }

  function readText(root, name, fallback) {
    const value = root.dataset[name]

    return value && value.trim() ? value.trim() : fallback
  }

  function replaceLabel(template, label) {
    return template.split("{label}").join(label)
  }

  function setStatus(status, message, isError) {
    status.textContent = message
    status.hidden = !message
    status.setAttribute("data-state", isError ? "error" : "success")
  }

  function renderCard(root, label, endpoint) {
    const eyebrowText = readText(root, "eyebrow", DEFAULT_EYEBROW)
    const titleText = readText(root, "title", DEFAULT_TITLE)
    const bodyText = readText(root, "text", DEFAULT_TEXT)
    const buttonText = readText(root, "button", DEFAULT_BUTTON)
    const successTemplate = readText(root, "success", "")
    const alreadyTemplate = readText(root, "already", "")
    const successUrl = readText(root, "successUrl", "")
    const errorUrl = readText(root, "errorUrl", "")
    const emailId = `glc-email-${nextEmailId}`
    nextEmailId += 1

    const eyebrow = document.createElement("p")
    eyebrow.className = "glc-eyebrow"
    eyebrow.textContent = eyebrowText

    const title = document.createElement("h2")
    title.className = "glc-title"
    title.textContent = titleText

    const text = document.createElement("p")
    text.className = "glc-text"
    text.textContent = bodyText

    const form = document.createElement("form")
    form.className = "glc-form"
    form.action = endpoint
    form.method = "post"
    form.noValidate = true

    const hiddenLabel = document.createElement("input")
    hiddenLabel.type = "hidden"
    hiddenLabel.name = "label"
    hiddenLabel.value = label

    const fieldLabel = document.createElement("label")
    fieldLabel.className = "glc-label"
    fieldLabel.htmlFor = emailId
    fieldLabel.textContent = "Email address"

    const row = document.createElement("div")
    row.className = "glc-row"

    const input = document.createElement("input")
    input.className = "glc-input"
    input.id = emailId
    input.name = "email"
    input.type = "email"
    input.autocomplete = "email"
    input.placeholder = "you@example.com"
    input.required = true

    const button = document.createElement("button")
    button.className = "glc-button"
    button.type = "submit"
    button.textContent = buttonText

    const status = document.createElement("p")
    status.className = "glc-status"
    status.setAttribute("role", "status")
    status.setAttribute("aria-live", "polite")
    status.hidden = true

    row.append(input, button)
    form.append(hiddenLabel, fieldLabel, row, status)
    root.replaceChildren(eyebrow, title, text, form)

    form.addEventListener("submit", async (event) => {
      event.preventDefault()

      const email = input.value.trim()
      input.value = email

      if (!email || !input.checkValidity()) {
        setStatus(status, "Please enter a valid email address.", true)
        input.focus()
        return
      }

      button.disabled = true
      button.textContent = "Adding you…"
      setStatus(status, "", false)

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, label })
        })

        let body = null

        try {
          body = await response.json()
        } catch {
          body = null
        }

        if (!response.ok) {
          const error = body && Array.isArray(body.errors) && body.errors[0] ? body.errors[0] : null
          const message =
            (error && error.message) ||
            (body && body.message) ||
            (body && body.error) ||
            "We could not add you to the list. Please try again."

          throw new Error(message)
        }

        form.reset()

        if (successUrl) {
          window.location.assign(successUrl)
          return
        }

        if (body && body.status === "already-labeled") {
          const fallback = `You're already on the list for ${label}.`
          setStatus(status, alreadyTemplate ? replaceLabel(alreadyTemplate, label) : fallback, false)
        } else {
          const fallback = "Check your email for a link to confirm your signup!"
          setStatus(status, successTemplate ? replaceLabel(successTemplate, label) : fallback, false)
        }
      } catch (err) {
        if (errorUrl) {
          window.location.assign(errorUrl)
          return
        }

        let message = "Something went wrong. Please try again."

        if (err instanceof TypeError) {
          message = "Could not reach the signup service. Please try again."
        } else if (err && typeof err.message === "string" && err.message) {
          message = err.message
        }

        setStatus(status, message, true)
      } finally {
        button.disabled = false
        button.textContent = buttonText
      }
    })
  }

  function init() {
    injectStyles()

    const cards = document.querySelectorAll("[data-ghost-label-card]")

    cards.forEach((root) => {
      if (root.getAttribute("data-glc-ready") === "true") {
        return
      }

      const label = (root.dataset.label || "").trim()

      if (!label) {
        console.warn("[ghost-label-card] missing data-label attribute")
        return
      }

      const endpoint = (root.dataset.endpoint || scriptEndpoint || defaultEndpoint).trim()

      root.classList.add("glc-card")
      root.setAttribute("data-glc-ready", "true")
      renderCard(root, label, endpoint)
    })
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init)
  } else {
    init()
  }
})()
