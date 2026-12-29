import { loadConfig } from "./config.js"
import { createGhostClient } from "./ghost.js"
import { createServer } from "./server.js"

const config = loadConfig()
const ghost = createGhostClient({
  url: config.ghostUrl,
  keyId: config.keyId,
  secret: config.secret
})
const server = createServer({
  ghost,
  corsOrigins: config.corsOrigins,
  allowedLabels: config.allowedLabels,
  siteOwnerEmail: config.siteOwnerEmail
})

server.listen(config.port, config.host, () => {
  console.log(`[label-service] listening on http://${config.host}:${config.port}`)
  console.log(`[label-service] Ghost: ${config.ghostUrl}`)
  console.log(`[label-service] allowed origins: ${config.corsOrigins.join(", ")}`)

  if (config.allowedLabels.length > 0) {
    console.log(`[label-service] allowed labels: ${config.allowedLabels.join(", ")}`)
  }
})

function shutdown() {
  server.close(() => {
    process.exit(0)
  })
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
