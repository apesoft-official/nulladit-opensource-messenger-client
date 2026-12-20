# Incident report · Phantom sign-in rollout

**NULLADIT · Apesoft Canada**  
**December 2, 2026 · Pacific Standard Time**

## What happened

The desktop browser client added Phantom for existing NULLADIT accounts. A user reported that the signature prompt failed to open. After the client fix, the prompt opened and displayed Phantom’s new-domain warning. The warning appeared during an off-chain Ethereum sign-in signature. That step generates no blockchain transaction or Solscan link. [Client rollout](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/133) · [Phantom issue #542 · source unavailable](#source-note)

## Rollout and response

| Time (PST) | Event |
| --- | --- |
| 21:20 | Added Phantom to the wallet picker for existing accounts. Account registration stayed on ZKsync Era. [PR #133](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/133) |
| 22:40 | Updated discovery to wait for Phantom’s Ethereum provider and prioritize it when multiple wallets are present. Browser regression tests passed. [PR #145](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/145) |
| 22:50 | Opened an upstream issue requesting domain review and asking what evidence Phantom accepts for an Ethereum message-only prompt. [Phantom issue #542 · source unavailable](#source-note) |
| 22:57 | Merged a follow-up that keeps the wallet connected in local mode if the gateway rejects sign-in. Messaging still requires a valid gateway session. [PR #149](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/149) |

## Status at reporting

The client fix restored the observed signature prompt. Phantom’s domain review remained open. The cited records had yet to verify successful production messaging sign-in with a registered Phantom account. [Phantom issue #542 · source unavailable](#source-note) · [Phantom’s new-domain warning guidance](https://help.phantom.com/articles/46274653769619)

## Source note

**December 19, 2026.** The [original December 2 report](https://github.com/apesoft-official/nulladit-opensource-messenger-client/blob/67e482a6b9d2abe3044ff18f930ecb3f1e813bfa/docs/incidents/2026-12-02-phantom-sign-in-rollout.md) cited `phantom/docs#542`. GitHub returned 404 for that page and 410 for its API record. The timeline above preserves what NULLADIT reported at the time. The current status of the domain review is unknown.

[Phantom’s guidance](https://help.phantom.com/articles/46274653769619) explains the warning. [PR #145](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/145) documents the client fix for delayed provider discovery. Neither source establishes domain approval or a successful production sign-in.
