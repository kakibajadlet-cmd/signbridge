export const OFFICIAL_BASE_URL = 'https://api.sign-speak.com/v1'

export interface Config {
  apiKey: string
  baseUrl: string
  /** Model for final translations. gaze kept the meaning of more phrases than glance, see docs/evaluation.md. */
  model: string
  /** Faster model for the words that appear while the person is still signing. */
  interimModel: string
  avatarModel: string
  avatar: string
  port: number
  maxClipSeconds: number
  maxPerHour: number
  maxPerDay: number
  trustProxy: number
}

function integer(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

/** Reads configuration from environment variables. The API key stays in this process. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    apiKey: (env.SIGNSPEAK_API_KEY ?? '').trim(),
    // Only the automated tests override this. The UI shows a warning when it isn't the official API.
    baseUrl: (env.SIGNSPEAK_BASE_URL || OFFICIAL_BASE_URL).replace(/\/+$/, ''),
    model: (env.SIGNSPEAK_MODEL || 'iris.5.gaze').trim(),
    interimModel: 'iris.5.glimpse',
    avatarModel: 'slg.3.md',
    avatar: (env.SIGNSPEAK_AVATAR || 'default-female').trim(),
    port: integer(env.PORT, 8787, 0, 65535),
    maxClipSeconds: integer(env.MAX_CLIP_SECONDS, 30, 5, 120),
    maxPerHour: integer(env.MAX_CLIPS_PER_HOUR, 40, 1, 100_000),
    maxPerDay: integer(env.MAX_CLIPS_PER_DAY, 300, 1, 1_000_000),
    trustProxy: integer(env.TRUST_PROXY, 0, 0, 10),
  }
}
