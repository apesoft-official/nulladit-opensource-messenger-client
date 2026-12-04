# NOMC contributor instructions

Read and follow [CONSTITUTION.md](CONSTITUTION.md) before modifying or publishing code. Stop if a change requires private source, secrets, undocumented privileged interfaces or unverified network configuration. Do not weaken release gates.

For every relevant engineering sweep, execute the constitution's mandatory dual-target maintenance checklist: updated device client installers AND independently deployable websites/apps. Report evidence or blockers for both; do not certify completion on documentation alone.

## Canadian law research requirement

Before relevant client, authentication, telemetry, messaging, or installer changes, read the latest `docs/legal/` Canadian-law research note. Identify the affected personal data, purpose, consent or other legal assumption, collection and retention behavior, security controls, and any interception or disclosure issue. Apply data minimization and update tests or documentation when behavior changes. Flag legal questions for qualified Canadian counsel; do not treat this note as legal approval or technical evidence. Keep public research free of private implementation details, credentials, user data, and security-sensitive operations.

## Public research index

Keep the browser tab title and the structured website name exactly `nulladit.`,
including the lowercase letters and final period. Put search descriptions in
the description metadata. Change the displayed name only at the owner's explicit request.

When the project owner declares a new NULLADIT research project, update the
Research section in `index.html` as part of that work. Add the project name, a
short description, its current research or deployment status, and a link to
public documentation when available. Add the same project and primary source
to `public/llms.txt`. Run `npm run build` and
`node --test tests/public-discovery.test.mjs`, then verify the public pages and
text index on nulladit.org after publication.
