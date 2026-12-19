# Messaging registration on ZKsync Era

NULLADITMessagingRegistration was deployed on chain 324 at block 73,166,897. The deployment receipt succeeded. The deployment calldata, runtime bytecode, pricing and treasury addresses, and all five constructor exemptions were checked against the prepared release.

| Component | Mainnet address |
| --- | --- |
| Messaging registrar | `0x18918563bf8876db7951321ee5ef7318d8685706` |
| NVSPRegistrationPricing | `0xdEbbc5932516c6FC083b2F2B8aAd823402f148B5` |
| Registration treasury | `0x36D65A0c504FF318Be9eE6C04531D2ebc8217906` |

[Deployment transaction](https://explorer.zksync.io/tx/0x54f43c006cdbac9acab7fb21b87d81c16696f57b84170bb05960e2f608611117)

## What happens when a wallet registers

The browser reads the standard US$10 registration price and its ETH equivalent. The ETH quote changes with the pricing feed. A quote is read-only. The user approves the registration transaction in their wallet. The registrar enforces a maximum fee and a deadline, records one registration per wallet, forwards the fee in native ETH to the treasury, and refunds any excess to the payer. Network gas is separate. The five constructor-exempt wallets register with zero fee and pay their own gas. Quotes and individual registrations require no panel vote. The contract's fee exemptions are separate from personal contact approvals.

## Finishing setup after ZKsync confirmation

Use the wallet that registered. If you are still on the name screen, review the name and choose **Use account** to sign the reservation. After reconnecting with a confirmed receipt, choose **Open message session** first. An existing account can sign in directly. If sign-in cannot find a session and you never reserved a name, choose **Finish account setup**. If the saved transaction cannot be confirmed, **Resume without payment** can check for an earlier acceptance. Neither recovery action requests a new payment.

If the gateway declines a name request, the account may already exist or the setup session may have expired. The browser discards the setup authorization and offers a fresh, explicit sign-in with the same wallet. A setup signature cannot open a messaging session. If both steps keep failing, stop signing and check the selected address before contacting support. Do not pay again.

This choice is kept in memory for the current wallet. It adds no tracking, message inspection or stored signatures. A saved transaction reference remains available until successful sign-in or registration. Existing wallet checks, device authorization and gateway verification still apply.

### Permanent registration guarantee

When NULLADIT verifies a paid or fee-exempt registration on ZKsync Era and saves its acceptance, the wallet has met the enrollment requirement permanently. Ethereum finalization adds no waiting period. Even if ZKsync later reverses the transaction, NULLADIT honors that acceptance, preserves the wallet’s locked name and never requires a second registration fee. The operator bears any loss. A wallet can finish setup later if acceptance was recorded before the name was signed. An unsigned suggestion becomes permanent only when the user signs and the gateway locks it.

The guarantee covers the same wallet, registrar and chain. Signing in, approving contacts and accessing device keys retain their normal checks. A submitted transaction by itself does not prove registration. If a registration disappeared before a gateway could verify it, stop and contact support with the public transaction reference. Do not pay again.

### Client and gateway compatibility

- Compatible gateways announce `messaging_registration: "era-permanent-v1"` on `GET /health` and in authenticated name offers. The offer also reports `registration_accepted` for the signed-in wallet.
- The client sends `POST /setup/name` with `{"token":"<setup token>","registration_only":true}` to verify acceptance without changing the offered name. The response contains the same capability, `wallet`, `registrar` and boolean `accepted`. Treat an unavailable verification as a retry. Never interpret it as a new payment request.
- Each official gateway must use the current authoritative account records, including all prior acceptances and locked names, before it serves traffic. A lagging copy must stay out of service. Acceptance survives restarts, migration and chain rollback. No subsequent chain read is required for a recorded acceptance.
- Older gateways or bundled clients may still wait for finalization. A deployment is ready only after the operator verifies the capability and signed setup on each serving gateway.

A registration check can disclose the wallet address, registrar and request time to an external RPC service, potentially outside Canada. To prevent repeat charges the account service retains a pseudonymous lookup value and the fee classification for the lifetime of the permanent registration. The value can be linked to a known public wallet. These checks add no browser tracking, message contents or contact data.

## Deployment checks

Frankfurt deployed gateway revision `c8a50c022b19dc9ddf13983979a9fea707004459`. A disposable wallet completed a live setup challenge, obtained a name offer, and submitted a wallet-signed and device-signed request without paying. The gateway returned the deployed registrar address during setup and rejected that unpaid request. This check did not spend user funds. A successful paid end-to-end production signup has yet to be verified.

[Browser integration](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/49) · [Mainnet client configuration](https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/50)
