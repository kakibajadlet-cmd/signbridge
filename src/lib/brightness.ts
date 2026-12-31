const WIDTH = 32
const HEIGHT = 24

/** Below this average brightness (0 to 255) nobody could see the signer: covered lens or dark room. */
export const TOO_DARK = 12

/** Average brightness of what the video element shows now, or null when there is no frame yet. */
export function measureBrightness(video: HTMLVideoElement): number | null {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(video, 0, 0, WIDTH, HEIGHT)
  const { data } = context.getImageData(0, 0, WIDTH, HEIGHT)
  let sum = 0
  for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  return sum / (WIDTH * HEIGHT)
}
