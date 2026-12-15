# NULLADIT — 2026-11-29 continuity checkpoint

> **Historical record.** This report describes the November 29, 2026 test. See [NULLADIT encryption today](https://nulladit.org/encryption/) for the standard browser client and [Active Nodes](https://nulladit.org/?client=1&view=active-nodes) for gateway observations.

Status: functional experimental single-node browser messenger beta, not a production-security certification.

## Demonstrated
- Direct HTTPS Frankfurt founding gateway and browser wallet authentication; two accounts registered and exchanged encrypted messages in both directions.
- Automatic inbox updates and matching sequence 1–4 observed on both browsers.
- 797 regression tests passed on candidate 814212acd61fa32f93b4774fb7529470526804f0 in 62.784 seconds.
- 44 focused registry tests passed in 0.936 seconds on the combined candidate.
- Hybrid bidirectional synthetic-wallet research fixture passed; hybrid encryption is NOT activated in the official browser client.
- Contact persistence, public-key visibility, outgoing encrypted local history and layout improvements committed; latest full re-login persistence and automated browser regression remain to be independently verified.
- Legacy outgoing history may lack ordering metadata or may not be recoverable. Do not fabricate historical order.

## Revision references
- NOMC messenger reliability: d49ffb3f1ae6bf60c42586cbdc80bcad0ca255f9
- Core candidate gateway sequencing: 56ae6e50aef5e17e5d6a990b08d4c15b4a3eeb88 (post-regression candidate; not covered by the earlier 797-test result).
- Core hybrid fixture: df95a42f59fc5c08ca0fba899614d84d6797e9b8

## Boundaries and next session
Existing classical preview remains experimental, with no claim of independent security audit, distributed network availability, verified routing receipts or NODSEL source-to-release parity. PELAVIUM, VESTIGIUM and mining remain inactive. Preserve current accounts, device keys and database. Complete browser regression and same-device sent-history restoration; establish authoritative verified-node eligibility and test strict peer transport separately. Hybrid promotion requires applicable review and signed governance/owner authorization. Hourly confidentiality testing uses isolated synthetic fixtures only. Report vulnerabilities privately, not in public repository documentation.

Official interface: https://nulladit.org/?client=1
