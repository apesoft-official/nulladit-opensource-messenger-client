# SWC soundtrack engineering and regression results

## Verified revision

The final regression pass on December 4, 2026 used the public web client at [`e982039`](https://github.com/apesoft-official/nulladit-opensource-messenger-client/commit/e9820393f05abd692581f8ac5d28fb58d720ed78). The static build, all 57 Node tests, and the Chromium browser checks passed. The browser runs used synthetic audio and disposable wallet-provider fixtures. Mobile interactions were tested with touch emulation.

| Check | Observed result |
| --- | --- |
| Numeric filename ordering | The build emitted tracks numbered 01, 2 and 10 in numeric order and included the uppercase `.MP3` extension. |
| Desktop and mobile control | Each viewport showed one 32 × 32 px control in the upper-right corner. Playback started on user input and the same control then muted and unmuted it. |
| Muted playback | Output gain reached zero while the active track clock advanced and the analyser continued to return signal. Unmuting restored output. |
| Crossfade | The incoming deck started while the outgoing deck was active, then the outgoing deck stopped. A broken incoming track did not interrupt outgoing playback and the player recovered to the next playable track. |
| Wallet changes | The MetaMask and Coinbase provider fixtures confirmed playback survived account invalidation. |
| Reload resume | After reload, a new gesture resumed playback from the saved playhead. The desktop smoke test also confirmed the saved track and mute state. |
| Missing or malformed audio | Empty and unavailable playlists disabled playback with distinct statuses. Missing and undecodable tracks exposed a retry and recovered to playable audio. |
| Audio capture | Playback made zero observed calls to microphone or screen capture APIs. |

## Production verification

The [deployed playlist](https://nulladit.org/music/swc/playlist.json) returned an empty list. The source revision contained no uploaded MP3s, so there were zero published tracks to verify individually. A byte-for-byte comparison matched the [deployed player script](https://nulladit.org/src/swc-player.js) to the clean build. The checked production build contained no synthetic audio. The browser checks cover the web client. Standalone installer behavior remains unverified.

## Engineering review

[PR #138](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/138) shipped recovery when a crossfade track fails. The proposed Pages header in [PR #143](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/143) restricts media to the site’s own origin. Its review branch was brought up to date with main and its exact candidate [`cebfd70`](https://github.com/apesoft-official/nulladit-opensource-messenger-client/commit/cebfd70c5a3b715e8c85e155947097ba85151751) passed [Returning login regression](https://github.com/apesoft-official/nulladit-opensource-messenger-client/actions/runs/47063674426) and [Browser build and local tools checks](https://github.com/apesoft-official/nulladit-opensource-messenger-client/actions/runs/47063674655). The candidate remains in review and has not shipped through that PR.

## Reproduction

Use a clean checkout of the cited revision and run `npm ci`, `npm run build`, and `node --experimental-vm-modules --test tests/*.test.*`. For the browser smoke checks, install Playwright 1.56.1 and ethers 6.15.0 locally, install Playwright Chromium, and serve `dist` on loopback port 4173. Run `node tests/browser-wallet-smoke.mjs` once with `NULLADIT_TEST_WALLET=metamask` and again with `NULLADIT_TEST_WALLET=coinbase`. The smoke script supplies its own synthetic audio. To check numeric ordering in the build, use a separate temporary checkout with synthetic MP3s named with prefixes 01, 2 and 10, then inspect the generated playlist.
