/**
 * One live recognition call: camera video goes to Sign-Speak over WebRTC, and text
 * comes back while the person signs. Our server does the signaling, so this file
 * never handles a key or a client secret. Protocol: docs.sign-speak.com/guides/realtime
 */
import { request } from './api.ts'

export interface LiveResult {
  id: string
  text: string
}

export interface LiveHandlers {
  /** The session has a slot and can recognize signing. */
  onReady: () => void
  /** The text so far, while the person is still signing. */
  onInterim: (text: string) => void
  onFinal: (result: LiveResult) => void
  /** Hands-free only: the person started or stopped signing. */
  onActivity: (signing: boolean) => void
  onUsage: (seconds: number) => void
  /** The call ended without being asked to. Called at most once. */
  onLost: (code: string) => void
}

interface ServerEvent {
  type: string
  item_id?: string
  text?: string
  state?: string
  fatal?: boolean
  error?: { code?: string }
  usage?: { input_seconds?: number }
  reason?: string
}

export interface LiveConnection {
  start: () => boolean
  stop: () => boolean
  close: () => void
}

export function openLiveConnection(track: MediaStreamTrack, handsFree: boolean, handlers: LiveHandlers): LiveConnection {
  let closed = false
  let ready = false
  let sessionId: string | null = null
  let peer: RTCPeerConnection | null = null
  let events: RTCDataChannel | null = null

  function close() {
    if (closed) return
    closed = true
    peer?.close()
    // keepalive lets this finish even while the page is being closed.
    if (sessionId) void fetch(`/api/live/${sessionId}/end`, { method: 'POST', keepalive: true }).catch(() => {})
  }

  function lose(code: string) {
    if (closed) return
    close()
    handlers.onLost(code)
  }

  function handle(event: ServerEvent) {
    if (closed) return
    switch (event.type) {
      case 'session.admitted':
        ready = true
        handlers.onReady()
        break
      case 'slr.transcript.delta':
        handlers.onInterim(event.text ?? '')
        break
      case 'slr.transcript.done':
        handlers.onFinal({ id: event.item_id ?? crypto.randomUUID(), text: (event.text ?? '').trim() })
        break
      case 'sign_activity_detection.activity':
        handlers.onActivity(event.state === 'signing')
        break
      case 'usage.update':
        handlers.onUsage(event.usage?.input_seconds ?? 0)
        break
      case 'session.ended':
        lose(event.reason ?? 'live_ended')
        break
      case 'error':
        if (event.fatal) lose(event.error?.code ?? 'live_ended')
        break
    }
  }

  function send(type: string): boolean {
    if (closed || !ready || events?.readyState !== 'open') return false
    events.send(JSON.stringify({ type, event_id: crypto.randomUUID() }))
    return true
  }

  async function connect() {
    const session = await request<{ id: string; iceServers: RTCIceServer[] }>('/api/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handsFree }),
    })
    sessionId = session.id
    if (closed) {
      void fetch(`/api/live/${sessionId}/end`, { method: 'POST' }).catch(() => {})
      return
    }

    const connection = new RTCPeerConnection({ iceServers: session.iceServers })
    peer = connection
    events = connection.createDataChannel('sign-speak-events')
    events.onmessage = ({ data }) => handle(JSON.parse(data as string) as ServerEvent)
    events.onclose = () => lose('live_ended')
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed') lose('live_connection')
    }

    // The server reads the first media section as audio and the second as video, so audio comes first even unused.
    connection.addTransceiver('audio')
    connection.addTrack(track, new MediaStream([track]))

    const pending: (RTCIceCandidate | null)[] = []
    let answered = false
    const sendCandidates = () => {
      if (!pending.length || closed) return
      void fetch(`/api/live/${session.id}/candidates`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: candidateFragment(connection, pending.splice(0)),
      }).catch(() => {})
    }
    connection.onicecandidate = ({ candidate }) => {
      pending.push(candidate) // null means there are no more.
      if (answered) sendCandidates()
    }

    await connection.setLocalDescription(await connection.createOffer())
    const { answer } = await request<{ answer: string }>(`/api/live/${session.id}/offer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp' },
      body: connection.localDescription!.sdp,
    })
    if (closed) return
    await connection.setRemoteDescription({ type: 'answer', sdp: answer })
    answered = true
    sendCandidates()
  }

  connect().catch((error: { code?: string }) => lose(typeof error.code === 'string' ? error.code : 'live_unavailable'))

  return { start: () => send('slr.start'), stop: () => send('slr.stop'), close }
}

/** Candidates as an SDP fragment (RFC 8840): an m= line and a=mid per media section, then its candidates. */
function candidateFragment(connection: RTCPeerConnection, candidates: (RTCIceCandidate | null)[]): string {
  const byMid = new Map<string, string[]>()
  let done = false
  for (const item of candidates) {
    if (!item?.candidate) {
      done = true
      continue
    }
    const mid = item.sdpMid ?? '0'
    byMid.set(mid, [...(byMid.get(mid) ?? []), `a=${item.candidate}`])
  }
  const lines: string[] = []
  for (const [mid, found] of byMid) {
    const kind = connection.getTransceivers().find((transceiver) => transceiver.mid === mid)?.receiver.track.kind ?? 'audio'
    lines.push(`m=${kind} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...found)
  }
  if (done) lines.push('a=end-of-candidates')
  return lines.join('\r\n') + '\r\n'
}
