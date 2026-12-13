# Aurora conversation provider

The Messages screen accepts a build-time provider for a separate Aurora
distribution. Both wallet sign-in paths use the same contact picker. The
standard public build ships a null provider and continues to use the current
messenger. A configured build never resubmits an Aurora draft through that
messenger. There is no runtime provider URL or switch in local storage.

## Provider contract

A distributor must review the complete client and provider together. The
module at src/aurora-provider.js exports a default object with these members.

- `origin` is the exact HTTPS origin approved for the gateway.
- `verify()` must check the advertised release, cryptographic profile, receipt
  key and deployment mode against the package before contact lookup. Reject
  on any mismatch. Public readiness checks convey no authority.
- `contacts(session)` returns the authenticated identity and a contacts array
  of mutually approved peers with identity and mutual fields.
- `mount(panel, binding, signal)` synchronously attaches a device unlock
  action. The binding supplies identity, peer, wallet, session, isActive()
  and enroll(address, prompt, expires). This is privileged code. It must
  check membership, device keys, a valid device authorization and a pinned
  peer before messaging. Obtain separate confirmation from both enrolled
  devices for history transfer. Abort pending operations and clear visible
  history on cancellation. Reject incomplete transfers.

The provider must be packaged locally with the web app and reviewed before
distribution. Never give a third-party script access to the session. The
public staging preflight alone cannot supply a provider.

## Privacy and testing

The user signs in and explicitly enrolls devices. The selected gateway sees
the session and contact metadata for roster lookup, encrypted messages and
transfer timing. Decrypted history stays on the devices. The interface adds
no analytics, remote history inspection or persistent session logging.
Device storage, erasure, metadata retention, cross-border handling and lawful
requests require review for each distribution with qualified Canadian counsel.

Run npm ci, npm run build and node --experimental-vm-modules --test tests/*.test.*
for the independent public build. Use synthetic accounts for integration.
Test send, reply, resumption after interrupted delivery, device approval,
history restore and reload. Device installers require separate build, upgrade
and uninstall verification.
