import { NulladitClient } from './api.js';

export const AURORA_PASSAGE_REVIEW_PROFILE = Object.freeze({
  protocol: 'nulladit-aurora-passage-v1',
  sourceRevision: 'cc2c1d37492a66868873b63db0750f002e9ea646',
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
  'protocol', 'manifestDigest', 'freshnessDigest', 'archiveHead', 'sessionId', 'sourceDevice',
  'recipientDevice', 'direction', 'epoch', 'slots', 'innerFrameBytes',
  'outerFrameBytes', 'expiresAt', 'stateObservedAt', 'freshnessChallenge',
  'deviceApprovals', 'hybridConfirmation', 'outerEnvelope', 'durableEpoch', 'payload',
]);
const OUTER_FIELDS = Object.freeze(['suite', 'version', 'role', 'confirmed']);
const EPOCH_FIELDS = Object.freeze([
  'controller', 'checkpoint', 'resume', 'serializedReservations',
  'consumeReservationOnFailure', 'tombstoneRequired',
]);
const CHECKPOINT_FIELDS = Object.freeze(['id', 'next', 'slots', 'expiresAt']);
const CHALLENGE_FIELDS = Object.freeze([
  'version', 'nonce', 'issuedAt', 'expiresAt', 'passage', 'head',
  'epochId', 'checkpoint', 'sourceDevice', 'recipientDevice',
]);
const APPROVALS_FIELDS = Object.freeze(['source', 'recipient']);
const APPROVAL_FIELDS = Object.freeze(['role', 'manifestDigest', 'challenge', 'signature']);
const HYBRID_FIELDS = Object.freeze([
  'sourceIdentity', 'recipientIdentity', 'challenge', 'contextDigest',
  'sourceConfirmation', 'recipientConfirmation',
]);

function hex(value, minimum, maximum = minimum) {
  return typeof value === 'string' && value.length >= minimum &&
    value.length <= maximum && /^[a-f0-9]+$/.test(value);
}

function sameChallenge(left, right) {
  return CHALLENGE_FIELDS.every(name => left[name] === right[name]);
}

function validateChallenge(challenge, request) {
  exactObject(challenge, CHALLENGE_FIELDS, 'Aurora freshness challenge');
  if (challenge.version !== 1 || !hex(challenge.nonce, 64) ||
      !Number.isSafeInteger(challenge.issuedAt) ||
      !Number.isSafeInteger(challenge.expiresAt) ||
      challenge.expiresAt <= challenge.issuedAt ||
      challenge.expiresAt - challenge.issuedAt > 90 ||
      challenge.passage !== request.sessionId || challenge.head !== request.archiveHead ||
      challenge.epochId !== request.durableEpoch.checkpoint.id ||
      challenge.checkpoint !== request.durableEpoch.checkpoint.next ||
      challenge.sourceDevice !== request.sourceDevice ||
      challenge.recipientDevice !== request.recipientDevice ||
      challenge.expiresAt !== request.expiresAt ||
      request.stateObservedAt < challenge.issuedAt) {
    throw new Error('Invalid Aurora freshness challenge');
  }
}

function validateRequest(request, role) {
  exactObject(request, REQUEST_FIELDS, 'Aurora Passage request');
  exactObject(request.outerEnvelope, OUTER_FIELDS, 'Aurora outer envelope');
  exactObject(request.durableEpoch, EPOCH_FIELDS, 'Aurora durable epoch');
  exactObject(request.durableEpoch.checkpoint, CHECKPOINT_FIELDS,
    'Aurora durable epoch checkpoint');
  exactObject(request.deviceApprovals, APPROVALS_FIELDS, 'Aurora device approvals');
  exactObject(request.deviceApprovals.source, APPROVAL_FIELDS, 'Aurora source approval');
  exactObject(request.deviceApprovals.recipient, APPROVAL_FIELDS, 'Aurora recipient approval');
  exactObject(request.hybridConfirmation, HYBRID_FIELDS, 'Aurora hybrid confirmation');
  validateChallenge(request.freshnessChallenge, request);
  validateChallenge(request.deviceApprovals.source.challenge, request);
  validateChallenge(request.deviceApprovals.recipient.challenge, request);
  validateChallenge(request.hybridConfirmation.challenge, request);
  if (request.protocol !== AURORA_PASSAGE_REVIEW_PROFILE.protocol ||
      !hex(request.manifestDigest, 64) || !hex(request.freshnessDigest, 64) ||
      !hex(request.archiveHead, 64) || !hex(request.sessionId, 32, 64) ||
      !hex(request.sourceDevice, 32, 64) || !hex(request.recipientDevice, 32, 64) ||
      request.sourceDevice === request.recipientDevice ||
      request.direction !== 'source-to-recipient' ||
      !Number.isSafeInteger(request.epoch) || request.epoch < 0 ||
      request.epoch > 0xffffffff || request.slots !== 64 ||
      request.innerFrameBytes !== 4097 || request.outerFrameBytes !== 4113 ||
      !Number.isSafeInteger(request.expiresAt) || request.expiresAt < 1 ||
      !Number.isSafeInteger(request.stateObservedAt) ||
      request.deviceApprovals.source.role !== 'source' ||
      request.deviceApprovals.recipient.role !== 'recipient' ||
      request.deviceApprovals.source.manifestDigest !== request.manifestDigest ||
      request.deviceApprovals.recipient.manifestDigest !== request.manifestDigest ||
      !(request.deviceApprovals.source.signature instanceof Uint8Array) ||
      request.deviceApprovals.source.signature.length !== 64 ||
      !(request.deviceApprovals.recipient.signature instanceof Uint8Array) ||
      request.deviceApprovals.recipient.signature.length !== 64 ||
      !sameChallenge(request.freshnessChallenge, request.deviceApprovals.source.challenge) ||
      !sameChallenge(request.freshnessChallenge, request.deviceApprovals.recipient.challenge) ||
      !sameChallenge(request.freshnessChallenge, request.hybridConfirmation.challenge) ||
      request.hybridConfirmation.sourceIdentity !== request.sourceDevice ||
      request.hybridConfirmation.recipientIdentity !== request.recipientDevice ||
      !hex(request.hybridConfirmation.contextDigest, 64) ||
      !(request.hybridConfirmation.sourceConfirmation instanceof Uint8Array) ||
      request.hybridConfirmation.sourceConfirmation.length !== 32 ||
      !(request.hybridConfirmation.recipientConfirmation instanceof Uint8Array) ||
      request.hybridConfirmation.recipientConfirmation.length !== 32 ||
      request.outerEnvelope.suite !== 'NULLADIT-AURORA-PASSAGE-AES-256-GCM-V1' ||
      request.outerEnvelope.version !== 1 ||
      request.outerEnvelope.role !== role || request.outerEnvelope.confirmed !== true ||
      request.durableEpoch.controller !== 'nulladit-durable-epoch-v1' ||
      request.durableEpoch.serializedReservations !== true ||
      request.durableEpoch.consumeReservationOnFailure !== true ||
      request.durableEpoch.tombstoneRequired !== true ||
      typeof request.durableEpoch.resume !== 'boolean' ||
      !hex(request.durableEpoch.checkpoint.id, 64) ||
      !Number.isSafeInteger(request.durableEpoch.checkpoint.next) ||
      request.durableEpoch.checkpoint.next < 0 ||
      request.durableEpoch.checkpoint.next > request.slots ||
      request.durableEpoch.checkpoint.slots !== request.slots ||
      request.durableEpoch.checkpoint.expiresAt !== request.expiresAt ||
      !request.payload || Object.getPrototypeOf(request.payload) !== Object.prototype) {
    throw new Error('Invalid Aurora Passage request');
  }
  return request;
}

// This adapter is an explicit review seam, not a protocol implementation.
// It delegates only after exact release, hybrid-confirmation and outer-envelope
// checks, including the complete single-use freshness challenge in both device
// approvals and hybrid confirmation, durable reservations and exact checkpoints. It does not add a network endpoint or alter the ordinary message path.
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
