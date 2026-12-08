import {
  ContactSealExpiredError, ContactSealPairing, ContactSealRelay, contactSealAdmissionScope,
  contactSealCodeExpiry, contactSealInvitationQr, createContactSealCode,
} from './contact-seal.js';
import { exportPublicKeys } from './crypto.js';

export function contactSealPreviewMarkup(origin) {
  return origin ? '<section id="contact-seal-preview" aria-label="Contact Seal preview"></section>' : '';
}

const template = `<h3>Contact Seal preview</h3>
  <p>Use test identities. This preview verifies pairing but does not add a live messaging contact.</p>
  <button type="button" data-action="keys">Show my public device keys</button>
  <p data-keys hidden style="overflow-wrap:anywhere"></p>
  <form class="contact-form" autocomplete="off">
    <label>Your role
      <select name="role"><option value="sender">Send the sealed QR</option><option value="recipient">Receive the sealed QR</option></select>
    </label>
    <button type="button" data-action="code">Create private pairing code</button>
    <label>Private pairing code <input name="code" type="password" required maxlength="160" spellcheck="false"></label>
    <button type="button" data-action="reveal" aria-pressed="false">Show private code</button>
    <button type="button" data-action="invitation" aria-pressed="false" hidden>Show private invitation QR</button>
    <img data-invitation hidden alt="Private pairing invitation for your intended contact" style="max-width:100%;height:auto">
    <a data-save-invitation hidden download="nulladit-private-invitation.gif">Save private invitation QR</a>
    <p>Share the code privately outside NULLADIT. Only the sealed QR travels through the contact relay. If either person reloads before key confirmation, start over with a new code and verify each other again.</p>
    <label data-peer-identity hidden>Peer's verified identity <input name="peerIdentity" maxlength="32" spellcheck="false"></label>
    <label>Peer's public signing key <input name="signing" required maxlength="44" spellcheck="false"></label>
    <label>Peer's public encryption key <input name="encryption" required maxlength="44" spellcheck="false"></label>
    <label><input name="verified" type="checkbox" required> I verified both public keys with my contact.</label>
    <button type="submit">Verify contact</button>
  </form>
  <button type="button" data-action="next" hidden>Check for peer verification</button>
  <button type="button" data-action="restart" hidden>Start over</button>
  <p data-status role="status" aria-live="polite"></p>`;

const messages = {
  'awaiting-peer-verification': 'Waiting for your contact to verify your keys.',
  'ready-for-qr': 'Both contacts verified. The sealed QR can now be exchanged.',
  'awaiting-qr-receipt': 'Sealed QR sent. Waiting for your contact to receive it.',
  'awaiting-key-confirmation': 'Sealed QR opened. Waiting for the sender to confirm the key.',
  complete: 'Both endpoints confirmed the key. Pairing preview complete.',
};

export class ContactSealPreview {
  #pairing;
  #role;
  #code = '';
  #busy = false;
  #consent = null;
  #consentStatus = null;
  #lifetime = new AbortController();
  #paint;

  reset() {
    this.#lifetime.abort();
    this.#lifetime = new AbortController();
    this.#pairing = null;
    this.#role = null;
    this.#code = '';
    this.#busy = false;
    this.#consent = null;
    this.#consentStatus = null;
    this.#paint?.(true);
  }

  mount(section, { origin, messageOrigin, authorize, request = fetch, resolveConsent = null }) {
    section.innerHTML = template;
    const form = section.querySelector('form');
    const fields = form.elements;
    const status = section.querySelector('[data-status]');
    const next = section.querySelector('[data-action="next"]');
    const restart = section.querySelector('[data-action="restart"]');
    const reveal = section.querySelector('[data-action="reveal"]');
    const invitationButton = section.querySelector('[data-action="invitation"]');
    const invitationImage = section.querySelector('[data-invitation]');
    const saveInvitation = section.querySelector('[data-save-invitation]');
    const hideInvitation = () => {
      invitationImage.hidden = true;
      invitationImage.removeAttribute('src');
      saveInvitation.hidden = true;
      saveInvitation.removeAttribute('href');
      invitationButton.textContent = 'Show private invitation QR';
      invitationButton.setAttribute('aria-pressed', 'false');
    };
    const publicKeys = section.querySelector('[data-keys]');
    section.querySelector('[data-peer-identity]').hidden = resolveConsent === null;
    fields.peerIdentity.required = resolveConsent !== null;
    const render = (resetForm = false) => {
      if (resetForm) {
        hideInvitation();
        invitationButton.hidden = true;
        form.reset();
        revealCode(false);
        publicKeys.textContent = '';
        publicKeys.hidden = true;
      }
      const phase = this.#pairing?.phase;
      const save = phase === 'complete' && this.#consent !== null;
      form.hidden = Boolean(this.#pairing);
      next.hidden = !phase || (phase === 'complete' && (!save || this.#consentStatus === 'committed'));
      restart.hidden = !phase;
      next.textContent = save ? (this.#consentStatus === 'pending' ? 'Check contact approval' : 'Save verified contact')
        : phase === 'ready-for-qr'
        ? (this.#role === 'sender' ? 'Send sealed QR' : 'Receive sealed QR')
        : phase === 'verify' ? 'Retry verification'
          : phase === 'awaiting-peer-verification' ? 'Check for peer verification' : 'Check key confirmation';
      for (const control of section.querySelectorAll('button, input, select')) control.disabled = this.#busy;
      if (!this.#pairing) fields.code.value = this.#code;
      status.textContent = save ? ({
        pending: 'Waiting for your contact to save the verified pairing.',
        committed: 'Both approvals recorded. Contact saved.',
      }[this.#consentStatus] ?? 'Key confirmed. Save the verified contact when ready.') : (messages[phase] ?? '');
    };
    const revealCode = (visible) => {
      fields.code.type = visible ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(visible));
      reveal.textContent = visible ? 'Hide private code' : 'Show private code';
    };
    this.#paint = render;
    for (const field of [fields.peerIdentity, fields.signing, fields.encryption]) {
      field.addEventListener('input', () => {
        if (fields.verified.checked) {
          fields.verified.checked = false;
          status.textContent = 'Contact details changed. Verify both device keys with your contact again.';
        }
      });
    }
    restart.onclick = () => this.reset();
    reveal.onclick = () => revealCode(fields.code.type === 'password');

    const run = async (work) => {
      if (this.#busy) return;
      const lifetime = this.#lifetime;
      this.#busy = true;
      render();
      let notice;
      try { notice = await work(lifetime.signal); }
      catch (error) {
        if (error instanceof ContactSealExpiredError && !lifetime.signal.aborted) {
          this.reset();
          status.textContent = 'This invitation expired. Create a new private pairing code and verify each other again.';
        } else {
          notice = 'Contact Seal could not complete this step. Check the details or try again.';
        }
      }
      finally {
        if (!lifetime.signal.aborted) {
          this.#busy = false;
          this.#paint();
          if (notice && section.isConnected) status.textContent = notice;
        }
      }
    };

    invitationButton.onclick = () => {
      if (!invitationImage.hidden) return hideInvitation();
      void run(() => {
        invitationImage.src = contactSealInvitationQr(fields.code.value);
        invitationImage.hidden = false;
        saveInvitation.href = invitationImage.src;
        saveInvitation.hidden = false;
        invitationButton.textContent = 'Hide private invitation QR';
        invitationButton.setAttribute('aria-pressed', 'true');
      });
    };
    fields.code.addEventListener('input', () => {
      hideInvitation();
      invitationButton.hidden = true;
      this.#code = fields.code.value;
    });
    section.querySelector('[data-action="code"]').onclick = () => {
      hideInvitation();
      invitationButton.hidden = false;
      this.#code = createContactSealCode(Date.now(), { admission: Boolean(resolveConsent) });
      fields.role.value = 'sender';
      fields.code.value = this.#code;
      fields.code.focus();
    };

    section.querySelector('[data-action="keys"]').onclick = () => run(async (signal) => {
      const keys = await authorize();
      signal.throwIfAborted();
      const exported = await exportPublicKeys(keys);
      signal.throwIfAborted();
      publicKeys.textContent = `Signing key ${exported.device_public} · Encryption key ${exported.encryption_public}`;
      publicKeys.hidden = false;
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity() || !fields.verified.checked || this.#pairing) return;
      hideInvitation();
      const role = fields.role.value;
      const code = fields.code.value.trim();
      const peer = { signing: fields.signing.value.trim(), encryption: fields.encryption.value.trim() };
      const peerIdentity = fields.peerIdentity.value.trim();
      void run(async (signal) => {
        contactSealCodeExpiry(code);
        const keys = await authorize();
        signal.throwIfAborted();
        const relay = new ContactSealRelay(origin, {
          siteOrigin: section.ownerDocument.location.origin, messageOrigin,
          request: (url, options) => request(url, {
            ...options, signal: AbortSignal.any([signal, options.signal]),
          }),
        });
        const scope = resolveConsent && await contactSealAdmissionScope(code);
        signal.throwIfAborted();
        const consent = resolveConsent && await resolveConsent({
          peerIdentity, peer, ...scope, signal,
        });
        signal.throwIfAborted();
        if (consent?.status === 'pending') {
          return 'Your device approval is saved. Choose Verify contact again after your contact approves.';
        }
        if (resolveConsent && (typeof consent?.commit !== 'function' || typeof consent.binding !== 'string')) {
          throw Error('Contact consent is unavailable');
        }
        const pairing = new ContactSealPairing({
          code, role, keys, peer, relay, completionBinding: consent?.binding,
        });
        this.#pairing = pairing;
        this.#consent = consent;
        this.#role = role;
        this.#code = '';
        form.reset();
        revealCode(false);
        await pairing.verifyPeer();
      });
    });

    next.onclick = () => run(async (signal) => {
      await authorize();
      signal.throwIfAborted();
      const pairing = this.#pairing;
      if (pairing.phase === 'complete') {
        const pairingId = pairing.confirmedPairingId;
        if (pairingId === null) throw new ContactSealExpiredError();
        const result = await this.#consent.commit({ pairingId, signal });
        signal.throwIfAborted();
        if (result !== 'pending' && result !== 'committed') throw Error('Invalid consent state');
        this.#consentStatus = result;
      } else if (pairing.phase === 'verify') await pairing.verifyPeer();
      else if (pairing.phase === 'awaiting-peer-verification') await pairing.checkPeer();
      else if (pairing.phase === 'ready-for-qr') {
        const qr = await pairing.exchangeQr();
        if (qr === null && this.#role === 'recipient') {
          return 'The sealed QR has not arrived. Choose Receive sealed QR again after your contact sends it.';
        }
      } else if (this.#role === 'sender') {
        if (!await pairing.finishSender()) {
          return 'Waiting for the QR receipt. Check again after your contact opens the sealed QR.';
        }
      } else if (!await pairing.finishRecipient()) {
        return 'Your receipt was sent. Choose Check key confirmation again after the sender confirms.';
      }
    });
    render();
  }
}
