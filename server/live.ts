import { randomUUID } from 'node:crypto'
import { ApiError } from './errors.ts'
import type { LiveSecret, SignSpeakClient } from './signSpeak.ts'

/** A forgotten session holds one of the account's two live slots, so the server ends it after this long. */
const MAX_SESSION_MS = 10 * 60 * 1000

interface LiveSession {
  secret: string
  callId: string | null
  timer: NodeJS.Timeout
}

/** Live calls by our own random id. Client secrets stay in here and are never sent to the browser. */
export class LiveSessions {
  #client: SignSpeakClient
  #sessions = new Map<string, LiveSession>()

  constructor(client: SignSpeakClient) {
    this.#client = client
  }

  async create(handsFree: boolean): Promise<{ id: string; iceServers: LiveSecret['iceServers'] }> {
    const { secret, iceServers } = await this.#client.createLiveSecret(handsFree)
    const id = randomUUID()
    const timer = setTimeout(() => void this.end(id), MAX_SESSION_MS)
    timer.unref()
    this.#sessions.set(id, { secret, callId: null, timer })
    return { id, iceServers }
  }

  async open(id: string, offer: string): Promise<string> {
    const session = this.#get(id)
    if (session.callId) throw new ApiError(409, 'live_already_open', 'This live session is already open.')
    const { callId, answer } = await this.#client.openCall(session.secret, offer)
    session.callId = callId
    // The page may have left while the call was being opened.
    if (!this.#sessions.has(id)) await this.#hangUp(callId)
    console.log(`[live] ${callId} opened, ${this.#sessions.size} session(s)`)
    return answer
  }

  async addCandidates(id: string, fragment: string): Promise<void> {
    const { secret, callId } = this.#get(id)
    if (!callId) throw new ApiError(409, 'live_not_open', 'This live session is not open yet.')
    await this.#client.addCandidates(secret, callId, fragment)
  }

  /** Ends a session. Ending one that is already gone is fine. */
  async end(id: string): Promise<void> {
    const session = this.#sessions.get(id)
    if (!session) return
    this.#sessions.delete(id)
    clearTimeout(session.timer)
    if (session.callId) await this.#hangUp(session.callId)
  }

  async #hangUp(callId: string): Promise<void> {
    // The browser closing its connection ends the call too, so a failure here only means it is already over.
    await this.#client.hangUp(callId).catch(() => {})
    console.log(`[live] ${callId} ended`)
  }

  #get(id: string): LiveSession {
    const session = this.#sessions.get(id)
    if (!session) throw new ApiError(404, 'live_ended', 'This live session has ended.')
    return session
  }
}
