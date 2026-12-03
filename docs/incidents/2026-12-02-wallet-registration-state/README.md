# NULLADIT wallet registration-state incident

**Public engineering record - December 2, 2026**

**Status:** Resolved, tested, deployed, and verified at the production source edge.

**Tester acknowledgement:** **Nex** is a trusted, vetted tester and developer. Nex reproduced the incident using separate browser and wallet contexts and identified the exact mismatch between a genuinely new wallet and the user interface state.

## Download the branded report

[Download the branded PDF incident report](./NULLADIT-Wallet-Registration-Incident-Report-2026-12-02.pdf)

## Executive technical summary

The NULLADIT client incorrectly classified a new wallet as an existing messaging account. It displayed **Open message session**, requested an existing-account signature, and bypassed the new-account name-generation workflow.

The final defect was not caused by Cloudflare Access. It was a trust-boundary error in registration-state detection:

1. `POST /wallet/login/challenge` returned a structurally valid, wallet-only challenge for a never-used wallet.
2. The client-side `hasGatewayAccount()` function treated receipt of that challenge as proof that a messaging account existed.
3. `checkRegistrationStatus()` therefore set `networkRegistered = true`.
4. `messagingAction()` rendered **Open message session** instead of **Register this wallet**.

Challenge issuance is a pre-authentication protocol step. It proves only that the gateway can construct a challenge. It does **not** prove registration, identity ownership, successful payment, or account existence.

## Reproduction evidence

Apesoft sent an anonymous request using a never-used synthetic wallet:

```http
POST /wallet/login/challenge
Origin: https://nulladit.org
Content-Type: application/json

{"wallet":"0x2222222222222222222222222222222222222222"}
```

The gateway returned HTTP 200 with a generic challenge containing:

```text
Action: Sign in to an existing NULLADIT messaging account
Account: Existing account linked to this wallet
```

This response was valid as a challenge request but invalid as account-existence evidence.

## Cloudflare investigation

Apesoft tested the gateway without an existing Cloudflare Access session:

| Endpoint | Result | Interpretation |
|---|---:|---|
| `GET /health` | HTTP 200 | Gateway publicly reachable |
| `OPTIONS /setup/challenge` | HTTP 204 | Correct CORS preflight for `https://nulladit.org` |
| `POST /setup/challenge` | HTTP 200 | Valid anonymous setup challenge returned |

No Access redirect, email-policy interstitial, or expired Access-session rejection occurred. Historical Cloudflare policy logins were therefore excluded as the cause.

## Contributing MetaMask behavior

MetaMask authorization failures were observed in multiple provider error shapes:

- top-level EIP-1193 code `4100`;
- nested `data.originalError.code = 4100` inside a JSON-RPC error;
- authorization text without a usable top-level numeric code.

The client now recognizes these precise authorization failures. For MetaMask only, it refreshes `eth_accounts` permission, verifies that the selected wallet and ZKsync Era chain remain unchanged, and retries the user-approved signature exactly once. Coinbase does not receive the MetaMask-only permission method.

This provider compatibility issue contributed to the visible failure sequence, but it was not the final registration-state root cause.

## Corrected registration decision boundary

The production client now applies the following rule:

| Evidence | Client action |
|---|---|
| On-chain registrar confirms the wallet | **Open message session** |
| A specific browser-saved identity is accepted by the gateway | **Open message session** |
| Clean browser and unregistered wallet | **Register this wallet**, then name generation |
| Generic wallet-only login challenge | Never accepted as registration evidence |

The registration-state call now explicitly excludes wallet-only lookup:

```js
hasGatewayAccount(wallet, { includeWalletOnly: false })
```

`hasGatewayAccount()` retains wallet-only lookup for the authenticated login path, where a wallet signature and returned session are subsequently validated. The same response is no longer used for pre-authentication account classification.

## Deployment history

| Commit | Pull request | Change |
|---|---:|---|
| `faa3866d` | #96 | Separated new-wallet and existing-wallet actions; added initial MetaMask 4100 recovery |
| `eb2f1651` | #97 | Added MetaMask-specific permission refresh after authorization failure |
| `66281133` | #99 | Recognized nested and message-only MetaMask authorization errors |
| `2ba525c3` | #100 | Stopped treating generic wallet-only challenges as account-existence proof |

## Verification

- Returning-login regression workflow run 205: passed.
- Browser build and local-tools workflow run 267: passed.
- Production source verified with `includeWalletOnly: false` in registration-state detection.
- Production source retained MetaMask authorization recovery.
- The existing US$10 Apesoft registration/payment path was not changed by the final classifier correction.

## Security and privacy assessment

The incident was an account-state and workflow-classification defect. Apesoft found no evidence that it exposed plaintext messages, private keys, wallet balances, registration funds, or private tester identity information. The failed path occurred before confirmed account registration.

## Scope limitation

This incident resolution applies to wallet registration-state detection and wallet-provider authorization compatibility. It does not claim completion of unrelated ratcheting, post-quantum activation, or synchronized multi-device message history work.

## Public references

- Repository: <https://github.com/apesoft-official/nulladit-opensource-messenger-client>
- Final corrective pull request: <https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/100>
- Final corrective commit: `2ba525c3a6e2e53fcabea46e4f9da374a382aaa4`

---

Apesoft Canada thanks **Nex**, trusted, vetted tester and developer, for reproducing the issue across clean browser and wallet states and materially improving the final regression boundary.
