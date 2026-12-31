# SignBridge

**Everyone deserves to be heard.**

SignBridge lets a person who signs and a person who doesn't talk to each other, in both directions:

- **ASL to speech.** English words appear while the person signs. The signer checks the text, then the app says it aloud.
- **Speech to ASL.** The other person speaks or types. The signer gets the reply as text and as an avatar signing in ASL.

The signer decides what is said in their name. Before anything is played aloud, they can read it, have it **signed back to them in ASL**, and fix a wrong word. IRIS 5 also reads every recording **a second time**, and the app asks the signer when the two readings differ.

Built with Sign-Speak's IRIS 5 for The IRIS 5 Hackathon 2026.

## Try it in one minute

Open **<https://signbridge-pp06.onrender.com>**. After a quiet period the free server needs up to a minute to wake up.

You don't need a camera, and you don't need to know ASL:

1. Press **Use a sample signer**, then **Start recording**. An avatar signs a message. IRIS 5 gets only the video and translates it for real.
2. Press **Check in ASL** to have the English signed back, then **Play audio**.
3. Type a reply. It is spoken, and signed in the conversation.

With a camera, press **Start camera** and sign. Turn on **Hands-free** to translate without pressing anything.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer and a Sign-Speak **secret** key (it starts with `s8k_sk_`) from <https://client.sign-speak.com/portal/keys>.

```bash
npm install
cp .env.example .env     # then put your key in .env as SIGNSPEAK_API_KEY
npm run build
npm start
```

Open <http://localhost:8787> in a current version of Chrome or Edge. On Windows you can double-click `start.cmd` instead of typing these commands. Without a key the app still runs, but it says that translation is off.

### Development

```bash
npm run dev          # server on :8787, app with live reload on http://localhost:5173
```

### Production

`npm run build` type-checks the code and writes the app to `dist/`. `npm start` serves the app and the API from one port, set with `PORT`. Browsers allow the camera only over `https` or on `localhost`, so a public deployment needs https.

The `Dockerfile` builds the same thing as a container, and `render.yaml` describes it for Render. Set `SIGNSPEAK_API_KEY` as a secret on the hosting platform, and `TRUST_PROXY=1` if the platform puts one proxy in front of the app.

## How Sign-Speak is used

| What the user sees | Sign-Speak API |
| - | - |
| Words appear while signing, final text 3 to 5 s after the signer stops | Real-time recognition over WebRTC: `iris.5.gaze` for the final text, `iris.5.glimpse` for interim words |
| "IRIS 5 read your recording again and got something else" | `POST /sign/translations` (`iris.5.gaze`) with the recorded clip, in the background |
| Hands-free mode | Sign Activity Detection with autotrigger |
| Translation when WebRTC is blocked or no live slot is free | `POST /sign/translations` with the recorded clip |
| Check in ASL, replies in ASL | `POST /sign/generations` (`slg.3.md`) |
| Voice on devices without an English one | `POST /audio/speech` (`tts.1`) |
| Key check at startup | `GET /models` (free) |

```
browser                          SignBridge server                Sign-Speak
camera
POST /api/live              ->   mints a client secret       ->   POST /realtime/client_secrets
POST /api/live/:id/offer    ->   opens the call with it      ->   POST /realtime/calls
camera video, WebRTC        ------------------------------->      IRIS 5
words as events             <-------------------------------
```

The recorder runs next to the live call. After a live translation, the recording is read again through the REST API as a check. If the call is lost or returns no text, the recording is used for the translation itself, so nobody has to sign the message again.

What you see is always the text the API returned. If IRIS 5 recognizes nothing, the app says so. There are no built-in answers, not even for the sample signer.

### Protecting the key and the credits

- The secret key stays on the server. The browser doesn't even get the one-time client secret: the server does all the WebRTC signaling.
- Every recording has a unique id that is sent as the `Idempotency-Key`. Double clicks and retries after a lost connection return the same job and are billed once.
- Recordings that are too short, too dark or not a video are stopped before they reach the paid API.
- The same text is signed or spoken once and then reused.
- Paid requests are limited per visitor and per day, idle live calls are closed after 3 minutes, and other websites can't call the server from a visitor's browser.

## How well does it work?

`npm run evaluate` has Sign-Speak's avatars sign 24 everyday phrases and translates the videos back. In the run saved in [docs/evaluation.md](docs/evaluation.md), `iris.5.glance` kept the meaning of 17 phrases and `iris.5.gaze` of 21, on the same videos. That is why SignBridge uses `iris.5.gaze`. The remaining mistakes matter: "I am allergic to peanuts" came back as something else entirely.

That is why SignBridge never speaks a translation on its own by default, and why the signer can have it signed back first. An avatar signs clearly and faces the camera, so this test shows that the pipeline works. It doesn't measure accuracy on real signers. [docs/accuracy.md](docs/accuracy.md) compares the avatar's signs with an ASL dictionary and shows which phrases fail and why.

## Checks

```bash
npm test                          # server and unit tests
npm run build && npm run test:e2e # the built app in real Chrome, four parts at once
npm run check:api                 # checks your key with the real API, free
npm run check:api -- clip.mp4     # translates a video with the real API, uses credits
npm run evaluate                  # the 24-phrase check above, uses about 2 min of API time
```

The first two use a stand-in for the Sign-Speak API (`tests/mock-sign-speak.ts`), so they cost nothing. It exists only in `tests/`. If the server is ever pointed at anything but the official API, the app shows a "Test mode" notice.

## Project layout

| Path | What is there |
| - | - |
| `server/` | Express server: Sign-Speak client, live calls, limits, API routes |
| `src/lib/liveConnection.ts` | The WebRTC call to IRIS 5 |
| `src/hooks/` | Camera, recording, live session, translation, speech output, speech recognition |
| `src/components/` | Interface |
| `src/lib/` | API calls, conversation, settings, texts in English and Russian |
| `tests/`, `scripts/` | Tests, the API check and the evaluation |

## Limits

- **ASL and English only.** That is what the Sign-Speak API supports. Other sign languages won't work. Replies in other languages are shown as text only.
- **AI makes mistakes,** in the translation and in the avatar's signing. SignBridge is for everyday conversation. For medical, legal or emergency situations, ask for a qualified interpreter.
- **Not yet tested with Deaf signers.** All checks so far used Sign-Speak's avatars.
- **Speech recognition depends on the browser.** Chrome and Edge support it and may send audio to their own online service. Elsewhere the app explains this, and typing always works.

## Privacy

When the camera is on, it is connected to Sign-Speak over an encrypted WebRTC connection so that translation starts at once. Signing is recognized only while the person records, or in hands-free mode. Recorded clips pass through the server's memory to Sign-Speak for the second reading, or for the translation itself when the live call fails. SignBridge doesn't save them. The second reading can be turned off in Settings. The conversation lives in the browser tab and disappears on reload. Only settings are stored in the browser.
