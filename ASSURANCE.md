# NULLADIT | Assurance and security readiness

Apesoft Canada maintains an industry assurance readiness program for NULLADIT. **Status: readiness in progress; no independent certification or SOC 2 attestation claimed.** Standards below are targets or review frameworks, not declarations of conformity.

## Repository scope
Official messenger client: wallet authentication, application/API security, privacy, accessibility, dependency integrity and release provenance.

## Assurance targets
- AICPA SOC 2 Security, Availability, Processing Integrity, Confidentiality and Privacy.
- ISO/IEC 27001, 27002, 27005, 27701, and applicable cloud controls (27017/27018); ISO 22301 and ISO/IEC 27031 continuity.
- NIST CSF 2.0 and SSDF; OWASP ASVS, API Security, smart contract and mobile guidance where applicable; CIS Controls and relevant benchmarks.
- OpenSSF Scorecard, SLSA, SBOM, dependency review and verifiable software release provenance.
- NIST FIPS 203/204/205 and relevant IETF specifications where applicable; independent cryptographic review; FIPS 140-3 only where required.
- WCAG 2.2 and applicability review of PIPEDA, BC PIPA, GDPR and relevant market requirements.

## Continuous review
The program calls for hourly review of available engineering and assurance evidence, risk-based remediation and regression checks. Human approvals and independent assessments occur at appropriate intervals. Missing evidence is not a passing result. Detailed vulnerability information, secrets and personal data must not be published. Public status statements must reflect verified results and actual scope.

## Operator safety and release integrity
Production node containment is a release gate: least privilege, restricted filesystem and shell access, independently enforced network isolation, authorized peer communication and authenticated management. Production claims require actual packaged-runtime evidence on supported platforms. Installer distribution must use a verified, approved artifact with source commit, checksum, signature where required, and successful applicable release gates. Failed or unverified builds must not supersede the last approved release. A preview is not proof of production containment.

**Preview distribution status (2026-11-29):** The November 27 Windows preview's downloaded bytes match the published checksum. The file does not have a verified Authenticode signature (Windows reports NotSigned). A scoped Microsoft Defender custom scan of the exact preview bytes on November 29 reported no threats; this is a point-in-time scan, not a guarantee of safety. It is not a production-approved installer; do not treat checksum consistency or a single scan as publisher authentication or safety clearance.

Audit evidence must not include plaintext conversations, wallet private keys or recovery phrases. Assurance does not authorize backdoors, weakened encryption or unauthorized contract changes.

Independent auditors and certification bodies determine formal outcomes; legal applicability requires qualified review. No automatic test suite substitutes for those assessments.

## Endpoint confidentiality scope
Browser-only messaging cannot guarantee confidentiality against full compromise of the browser that composes or displays plaintext. NULLADIT's proposed high-assurance mode separates sensitive message handling from the browser using an independently trusted endpoint. This is a design and assurance target, not a claim of implementation, deployment, independent review or immunity to endpoint compromise. Browser hardening remains required in all modes.

## Lattice cryptography and Aurora Passage

NULLADIT plans to continue the hybrid post-quantum rollout for ordinary messaging and authorized device-to-device Vorticavium history transfers. See [the December 4 announcement](docs/LATTICE-CRYPTOGRAPHY-ANNOUNCEMENT-2026-12-04.md) for the research assessment, the role of the Triple Ratchet, and how Exact Transit verifies history before import. Production availability requires release-specific evidence.
