import test from 'node:test';
import assert from 'node:assert/strict';
import { nickname, saveNickname, forgetNickname, removeWithdrawnNicknames } from '../src/contact-nicknames.js';

const origin = 'https://example.invalid';
const peer = 'cedar-loon-4828';
function fixture(t) {
  const data = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  }});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const approvals = {token: 'synthetic-token', contacts: [{identity: peer, mutual: true}]};
  const wallet = '0x'+'a'.repeat(40);
  const state = {wallet, sessionWallet: wallet, identity: 'my-account',
    session: approvals.token, sessionExpires: Date.now()/1000 + 300, contactApprovals: approvals};
  return {data, state, approvals, save: value => saveNickname(state, origin, approvals, peer, value)};
}

test('only the current successful mutual approval allows edits', t => {
  const {state, approvals, save, data} = fixture(t);
  for (const mutual of [false, null, 1, 'true', undefined]) {
    approvals.contacts[0].mutual = mutual;
    assert.throws(() => save('Sam'), /Refresh approvals/);
  }
  approvals.contacts[0].mutual = true;
  approvals.contacts.push({identity: peer, mutual: false});
  assert.throws(() => save('Sam'));
  approvals.contacts.pop();
  approvals.pending = true;
  assert.throws(() => save('Sam'));
  approvals.pending = false;
  approvals.message = 'Unavailable';
  assert.throws(() => save('Sam'));
  approvals.message = '';
  state.contactApprovals = {...approvals};
  assert.throws(() => save('Sam'));
  state.contactApprovals = approvals;
  state.session = 'new-token';
  assert.throws(() => save('Sam'));
  state.session = approvals.token;
  state.sessionExpires = 0;
  assert.throws(() => save('Sam'));
  assert.equal(data.size, 0);
});

test('nickname is a separate local preference scoped to node, wallet, account and peer', t => {
  const {state, approvals, save, data} = fixture(t);
  const original = JSON.stringify(state);
  save('   Lake 🦦 ');
  assert.equal(data.size, 1);
  assert.ok(![...data.keys()][0].includes(approvals.token));
  assert.equal(JSON.stringify(state), original);
  assert.equal(nickname(state, origin, peer), 'Lake 🦦');
  assert.equal(nickname(state, 'https://other.invalid', peer), '');
  assert.equal(nickname(state, origin, 'other-identity'), '');
  const otherWallet = '0x'+'b'.repeat(40);
  assert.equal(nickname({...state, wallet:otherWallet, sessionWallet:otherWallet}, origin, peer), '');
  for (const change of [{wallet:'0x'+'b'.repeat(40)}, {identity:'second-account'}, {session:null}, {sessionExpires:0}]) {
    assert.equal(nickname({...state, ...change}, origin, peer), '');
  }
  const restored = {...state, session:'next-login'};
  assert.equal(nickname(restored, origin, peer), 'Lake 🦦');
  save('Maya');
  assert.equal(nickname(state, origin, peer), 'Maya');
  forgetNickname(state, origin, peer);
  assert.equal(data.size, 0);
});

test('reject blank, overly long and directional control text without losing the saved value', t => {
  const {state, save} = fixture(t);
  save('🍁'.repeat(40));
  for (const invalid of ['   ', '\u200b', 'x'.repeat(41), 'a\nb', 'x\u202ey']) assert.throws(() => save(invalid));
  assert.equal(nickname(state, origin, peer), '🍁'.repeat(40));
});

test('only an explicit withdrawal clears a saved nickname on refresh', t => {
  const {state, save, data} = fixture(t);
  save('Maya');
  for (const mutual of [true, undefined, null, 'false']) {
    removeWithdrawnNicknames(state, origin, [{identity: peer, mutual}]);
    assert.equal(nickname(state, origin, peer), 'Maya');
  }
  removeWithdrawnNicknames(state, origin, [{identity: peer, mutual: false}]);
  assert.equal(data.size, 0);
});

test('unavailable browser storage fails locally with a useful error', t => {
  const {state, save} = fixture(t);
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, get() { throw Error('blocked'); }});
  assert.equal(nickname(state, origin, peer), '');
  assert.throws(() => save('Maya'), /Check site storage/);
});
