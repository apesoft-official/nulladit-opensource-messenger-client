# INVICTAVIUM — research charter and agent directive
Status: research only, adopted as a project design requirement 2026-11-30. Production integration follows verified VESTIGIUM deployment, independent review and applicable constitutional governance approval. This document is not enacted legislation or an on-chain amendment.

## Constitutional design rule
Blockchain ownership, signatures, consensus, node authority, VESTIGIUM evidence, Apesoft and governance must not by themselves confer access to messaging secrets or authorize replacement of an established messaging identity. Assume total EVM authentication compromise. Independently generated endpoint credentials control messaging identity; never derive secrets from wallet keys or signatures. Preserve privacy, consent and cryptographic continuity.

## Research and agent instructions
Study standardized ML-KEM, ML-DSA, SLH-DSA, hybrid authenticated key establishment, ratchets, independent recovery and device enrollment, contact pinning, witnessed key transparency, rollback resistance, wallet migration and independent release trust. Use isolated synthetic fixtures, test complete wallet compromise, malicious chain state, node equivocation, downgrade and recovery abuse. Record evidence, limitations, revisions and citations. No claims of absolute quantum immunity. No production changes, mining activation or contract deployment under this research charter. Public documentation must exclude sensitive findings and private implementation details.

## Smart contract necessity gate
Default: zero new contracts. Off-chain independent identity, recovery, encryption and key transparency must not depend on EVM security. Audit existing Aurora contracts for eligibility and wallet migration compatibility. Consider a narrowly scoped eligibility migration adapter or governance/release registry change only if an indispensable requirement cannot be met with existing contracts or off-chain mechanisms. Document exact necessity, alternatives, authority, failure modes and audits; require panel approval before any new contract. Never store messaging secrets or make blockchain state the sole identity authority.

## References
- https://csrc.nist.gov/pubs/fips/203/final
- https://csrc.nist.gov/pubs/fips/204/final
- https://csrc.nist.gov/pubs/fips/205/final
- https://signal.org/docs/specifications/pqxdh/
- https://www.rfc-editor.org/rfc/rfc9162.html

Research roadmap: establish threat model; audit existing boundaries; design independent identity and recovery; prototype in isolation; verify VESTIGIUM prerequisite; independent review; governance decision; only then consider production integration.
