# Round-trip check

Sign-Speak's avatar signed each phrase, then two IRIS 5 models translated the same video. SignBridge uses iris.5.gaze. Run on 2026-12-31, 137 s of API time.

An avatar signs clearly and faces the camera, so this shows that the pipeline works. It doesn't measure accuracy on real signers.

| Signed | iris.5.glance | iris.5.gaze | Avatar |
| - | - | - | - |
| Hello, nice to meet you. | Hi! Nice to meet you! | same | default-female |
| My name is David. What is your name? | My name is David. | My name is David. What's your name? | default-male |
| Thank you for your help. | Thank you for your help! | same | v2-subject-1 |
| I am Deaf. Can you write that down, please? | I'm deaf. Can you write that down? | I'm deaf. Can you write that down, please? | v2-subject-2 |
| Where is the bathroom? | Where is the bathroom? | same | v2-subject-3 |
| How much does this cost? | How much does this cost? | same | default-female |
| I would like a coffee and a sandwich. | I'd like a coffee and something sweet. | I'd like a coffee and a sandwich. | default-male |
| I have an appointment at three o’clock. | I have an appointment at two o'clock. | same | v2-subject-1 |
| Can you help me find the train station? | Can you help me find the train station? | same | v2-subject-2 |
| My daughter is sick and has a fever. | My daughter is sick. | My daughter is sick and has a fever. | v2-subject-3 |
| I am allergic to peanuts. | I'm not disagreeing. | I'm a famous secret. | default-female |
| Please call my sister. | Please call my sister. | same | default-male |
| I do not understand. Please say it again. | I don't understand. Please say it again. | same | v2-subject-1 |
| What time does the store close? | What time does the store close? | same | v2-subject-2 |
| I lost my phone yesterday. | I lost my phone yesterday. | same | v2-subject-3 |
| I need to return this shirt because it is too small. | I need to take this shirt back because it's too small. | I need to return this shirt because it's too small. | default-female |
| Is this seat free? | This seat is free. | same | default-male |
| I live in Chicago with my family. | I live in Chicago with my family. | same | v2-subject-1 |
| I will come back tomorrow morning. | I will come back tomorrow morning. | same | v2-subject-2 |
| The food was delicious. | The food is delicious! | The food was delicious. | v2-subject-3 |
| I am looking for a job. | I'll look for a job. | I'm looking for a job. | default-female |
| My car is broken. | My car is broken. | same | default-male |
| See you next week. Have a good weekend! | See you next week! | Have a good weekend! See you next week. | v2-subject-1 |
| I did not order this. | I didn't order this. | same | v2-subject-2 |
