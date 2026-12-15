# Hybrid Messaging Integration Test Update - 2026-11-29

> **Historical record.** This report describes the November 29, 2026 test. See [NULLADIT encryption today](https://nulladit.org/encryption/) for the standard browser client and [Active Nodes](https://nulladit.org/?client=1&view=active-nodes) for gateway observations.

## Status

A bidirectional hybrid-encrypted messaging integration test passed between two temporary wallets in an isolated research fixture. The official browser messenger integration remains **pending**.

The test covered Wallet A to Wallet B and Wallet B to Wallet A, elliptic-curve and lattice-based hybrid encryption, recipient-side decryption, dual-signature authentication, unauthorized-wallet rejection, replay rejection, tampered-signature rejection, and one-time prekey consumption. It completed in 0.347 seconds with zero errors.

## Evidence boundary

- Test commit in the private Core repository: `df95a42f59fc5c08ca0fba899614d84d6797e9b8`
- Targeted test: `tests/test_hybrid_preview_wallet_exchange.py` (1 test)
- Result: `PASS: bidirectional synthetic wallet hybrid payload over existing preview gateway (research fixture only)`
- The fixture ran from the Frankfurt host checkout in a Docker container configured with `--network none`. No public-network test was performed.
- The browser source tree built successfully, but the tested exchange is not yet integrated into the official browser messenger or demonstrated through its user interface.
- The node health response reported `experimental-local-preview` and `decentralized_network_live: false`.

## Remaining client gates

Official browser messenger integration, verified-node enforcement, a reviewed Triple Ratchet provider, and signed NODSEL promotion remain pending. Project-reported regression-suite status is 791 tests passed; that total is separate from the one targeted hybrid integration test.

Experimental WebCrypto API warnings appeared during the fixture run. They did not fail the test, but they do not establish production readiness. This milestone does not establish that hybrid encryption is active in a published browser or installer release.
