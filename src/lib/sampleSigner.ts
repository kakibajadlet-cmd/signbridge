/**
 * A short ASL video that stands in for the camera, for people who have no camera or don't sign.
 * Only the picture is a sample: it goes through the same recording and the same IRIS 5 translation.
 */
const WIDTH = 640
const HEIGHT = 480
const FRAMES_PER_SECOND = 30

export interface SampleSigner {
  stream: MediaStream
  /** Signs the message once, from the start. Resolves when the signing is over. */
  play: () => Promise<void>
  /** Ends the message early. Then play() never resolves. */
  rest: () => void
  stop: () => void
}

export async function openSampleSigner(): Promise<SampleSigner> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.src = '/sample-signer.mp4'
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('The sample video did not load.'))
  })
  // Chrome can't draw a video that has never played.
  await video.play()
  video.pause()
  video.currentTime = 0

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')!
  const scale = Math.max(WIDTH / video.videoWidth, HEIGHT / video.videoHeight)
  const width = video.videoWidth * scale
  const height = video.videoHeight * scale
  let frame = 0
  const draw = () => {
    context.drawImage(video, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height)
    // Browsers send a frame only when the canvas changes, and recording starts with the first frame.
    // One pixel changes every time, so the stream keeps going while the video rests.
    context.fillStyle = frame++ % 2 ? '#ffffff' : '#eeeeee'
    context.fillRect(0, 0, 1, 1)
  }
  draw()
  const timer = setInterval(draw, 1000 / FRAMES_PER_SECOND)

  return {
    stream: canvas.captureStream(FRAMES_PER_SECOND),
    play: async () => {
      video.currentTime = 0
      await video.play()
      await new Promise<void>((resolve) => (video.onended = () => resolve()))
    },
    rest: () => video.pause(),
    stop: () => {
      clearInterval(timer)
      video.pause()
    },
  }
}
