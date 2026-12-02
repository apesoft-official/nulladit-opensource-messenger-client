import { NulladitClient } from './api.js';

export const AURORA_PASSAGE_REVIEW_PROFILE = Object.freeze({
  protocol: 'nulladit-aurora-passage-v1',
  sourceRevision: 'f977cad6e8c40170b9012003bdcdff19f264a6aa',
  mode: 'review-only',
});

function exactObject(value, fields, label) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== fields.length ||
      Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error(`Invalid ${label}`);
  }
}

function validateRequest(request) {
  if (!request || Object.getPrototypeOf(request) !== Object.prototype) {
    throw new Error('Invalid Aurora Passage request');
  }
  return request;
}

// This adapter is an explicit review seam, not a protocol implementation.
// It lets independently reviewed public implementations be exercised by NOMC
// without copying private source or silently changing the ordinary message path.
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
      return implementation.sendHistory(validateRequest(request));
    },
    async receiveHistory(request) {
      return implementation.receiveHistory(validateRequest(request));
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
