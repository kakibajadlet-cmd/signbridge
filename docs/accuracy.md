# How accurate are the signs and the translation?

Checked on 2026-12-31 with Sign-Speak's avatars. No Deaf signer has reviewed SignBridge yet, so treat this as a technical check, not as proof of quality.

## Are the signs real ASL?

The sample signer's video was compared, still frame by still frame, with the written descriptions in the [ASL University dictionary](https://www.lifeprint.com/asl101/index.htm). The avatar signs "Can you help me find the train station? I need to meet my family." The comparison was made by an AI assistant from six frames per second, not by a fluent signer.

| Sign | Dictionary | In the video |
| - | - | - |
| [CAN](https://www.lifeprint.com/asl101/pages-signs/c/can.htm) | S hands move down | matches |
| [HELP](https://www.lifeprint.com/asl101/pages-signs/h/help.htm) | A hand lifted by the other hand; moving toward the signer means "you help me" | matches |
| [FIND](https://www.lifeprint.com/asl101/pages-signs/f/find.htm) | index finger closes on the thumb | matches, one-handed version |
| [TRAIN](https://www.lifeprint.com/asl101/pages-signs/t/train.htm) | H fingers move along the other H fingers | matches |
| [NEED](https://lifeprint.com/asl101/pages-signs/n/need.htm) | X hand moves down | matches |
| [MEET](https://www.lifeprint.com/asl101/pages-signs/m/meet.htm) | two upright index fingers come together | matches |
| [FAMILY](https://www.lifeprint.com/asl101/pages-signs/f/family.htm) | F hands trace a circle | matches |
| STATION | the dictionary page is empty | not confirmed |

## Why do other sites show different signs?

- **There is no universal sign language.** American, British and other sign languages are different languages ([NIDCD](https://www.nidcd.nih.gov/health/american-sign-language)). SignBridge uses American Sign Language only.
- **ASL itself varies** by region, age and person, like accents and dialects. Dictionaries often list several correct versions of one sign.

## Is the translation accurate?

Often, but not always. Two checks, in both of which every model read the same videos:

| Model | [24 everyday phrases](evaluation.md), meaning kept | The 7 hardest phrases, 3 avatars each |
| - | - | - |
| `iris.5.glance` | 17 of 24 | 11 of 21 |
| `iris.5.view` | not run | 10 of 21 |
| `iris.5.gaze` (used by SignBridge) | **21 of 24** | **13 of 21** |

Whether the meaning was kept was judged by an AI assistant. The videos and both readings can be made again with `npm run evaluate`.

What still goes wrong:

- **Small details change the meaning.** "David" became "Ravidx", three o'clock often became two, and "allergic to peanuts" became "allergic to patience".
- **Questions turn into statements.** "Is this seat free?" always came back as "This seat is free."
- **The cause is not always clear.** The mistake can be in the avatar's signing or in the translation. This check can't tell them apart.

## What helps, and what doesn't

| Idea | Result | In SignBridge |
| - | - | - |
| Larger model | 4 more phrases of 24 kept their meaning. The final text comes about 1.5 s later | yes |
| Reading the recording again after the live translation | In the running app it caught "allergic to patience" and "allergic to penicillin" and offered "peanuts". Once it offered something worse than the live text, so the signer chooses | yes |
| One press for "It's a question" | Fixes the most common mistake above | yes |
| The API's `hint` field with names and words | No effect in 63 readings: the same texts, with or without it | no |
| Showing the API's `confidence` | Misleading: a wrong text scored 0.998, a right one 0.653 | no |
| Larger video than 640×480 | No clear effect on 7 videos | no |
| Slower signing | No improvement on 21 videos | no |

No app can promise a translation without mistakes. SignBridge makes them visible before anyone hears them: the signer sees the text first, is asked when two readings differ, can have the text signed back in ASL, and can correct it.
