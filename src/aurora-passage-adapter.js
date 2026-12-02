import { NulladitClient } from './api.js';

export const AURORA_PASSAGE_REVIEW_PROFILE = Object.freeze({
  protocol: 'nulladit-aurora-passage-v1',
  sourceRevision: '36d426a906151a2ee4fcaaf6fb01cc0e6470c32d',
  mode: 'review-only',
});

function exactObject(value, fields, label) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== fields.length ||
      Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error(`Invalid ${label}`);
  }
}

const REQUEST_FIELDS = Object.freeze([
  'protocol', 'manifestDigest', 'sessionId', 'sourceDevice',
  'recipientDevice', 'direction', 'epoch', 'slots', 'innerFrameBytes',
  'outerFrameBytes', 'hybridConfirmation', 'outerEnvelope', 'payload',
]);
const OUTER_FIELDS = Object.freeze(['suite', 'version', 'role', 'confirmed']);

function hex(value, minimum, maximum = minimum) {
  return typeof value === 'string' && value.length >= minimum &&
    value.length <= maximum && /^[a-f0-9]+$/.test(value);
}

function validateRequest(request, role) {
  exactObject(request, REQUEST_FIELDS, 'Aurora Passage request');
  exactObject(request.outerEnvelope, OUTER_FIELDS, 'Aurora outer envelope');
  if (request.protocol !== AURORA_PASSAGE_REVIEW_PROFILE.protocol ||
      !hex(request.manifestDigest, 64) || !hex(request.sessionId, 32, 64) ||
      !hex(request.sourceDevice, 32, 64) || !hex(request.recipientDevice, 32, 64) ||
      request.sourceDevice === request.recipientDevice ||
      request.direction !== 'source-to-recipient' ||
      !Number.isSafeInteger(request.epoch) || request.epoch < 0 ||
      request.epoch > 0xffffffff || request.slots !== 64 ||
      request.innerFrameBytes !== 4097 || request.outerFrameBytes !== 4113 ||
      !(request.hybridConfirmation instanceof Uint8Array) ||
      request.hybridConfirmation.length !== 32 ||
      request.outerEnvelope.suite !== 'NULLADIT-AURORA-PASSAGE-AES-256-GCM-V1' ||
      request.outerEnvelope.version !== 1 ||
      request.outerEnvelope.role !== role || request.outerEnvelope.confirmed !== true ||
      !request.payload || Object.getPrototypeOf(request.payload) !== Object.prototype) {
    throw new Error('Invalid Aurora Passage request');
  }
  return request;
}

// This adapter is an explicit review seam, not a protocol implementation.
// It delegates only after exact release, hybrid-confirmation and outer-envelope
// checks. It does not add a network endpoint or alter the ordinary message path.
export function createAuroraPassageReviewAdapter(gate, implementation) {
  exactObject(gate, [
    'enabled',
    'protocol',
    'sourceRevision',
    'mode',
    'signingAuthorized',
    'productionAuthorized',
  ], 'Aurora Passage release gate');

  if (gate.enabled !== true ||
      gate.protocol !== AURORA_PASSAGE_REVIEW_PROFILE.protocol ||
      gate.sourceRevision !== AURORA_PASSAGE_REVIEW_PROFILE.sourceRevision ||
      gate.mode !== AURORA_PASSAGE_REVIEW_PROFILE.mode ||
      gate.signingAuthorized !== false || gate.productionAuthorized !== false) {
    throw new Error('Aurora Passage release gate is not review-ready');
  }
  if (!implementation || typeof implementation.sendHistory !== 'function' ||
      typeof implementation.receiveHistory !== 'function') {
    throw new Error('Aurora Passage review implementation required');
  }

  return Object.freeze({
    profile: AURORA_PASSAGE_REVIEW_PROFILE,
    async sendHistory(request) {
      return implementation.sendHistory(validateRequest(request, 'source'));
    },
    async receiveHistory(request) {
      return implementation.receiveHistory(validateRequest(request, 'recipient'));
    },
  });
}

export class AuroraPassageReviewClient extends NulladitClient {
  constructor(baseURL, identity, keys, sessionToken, sessionWalletGuard, passageAdapter) {
    super(baseURL, identity, keys, sessionToken, sessionWalletGuard);
    if (typeof passageAdapter?.sendHistory !== 'function' ||
        typeof passageAdapter?.receiveHistory !== 'function') {
      throw new Error('Aurora Passage review adapter is disabled');
    }
    this.passageAdapter = passageAdapter;
  }

  async sendHistoryTransfer(request) {
    return this.passageAdapter.sendHistory(request);
  }

  async receiveHistoryTransfer(request) {
    return this.passageAdapter.receiveHistory(request);
  }
}
