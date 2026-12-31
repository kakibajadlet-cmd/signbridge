/**
 * Identifies a clip from its first bytes. Browsers record MP4 or WebM; anything
 * else is refused here, before it can reach the paid API.
 */
export function detectVideoType(clip: Buffer): 'video/mp4' | 'video/webm' | null {
  if (clip.length < 12) return null
  if (clip.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4'
  if (clip.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm'
  return null
}
