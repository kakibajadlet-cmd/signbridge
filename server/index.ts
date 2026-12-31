import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'

const config = loadConfig()
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))

createApp(config, staticDir).listen(config.port, (error) => {
  if (error) {
    console.error(`SignBridge could not start: ${error.message}`)
    process.exit(1)
  }
  console.log(`SignBridge server: http://localhost:${config.port} (model ${config.model})`)
  if (!config.apiKey) {
    console.warn('SIGNSPEAK_API_KEY is not set. Copy .env.example to .env and add your key to turn on translation.')
  }
})
