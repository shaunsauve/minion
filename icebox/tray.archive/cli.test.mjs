import test from 'node:test';
import assert from 'node:assert/strict';
import { commandEnv, pickPort } from './cli.mjs';

test('the launcher picks a port and never keeps the operator flag or 4247', () => {
  assert.equal(pickPort({}, () => ({ status: 0, stdout: '40816\n', stderr: '' })), '40816');
  assert.equal(pickPort({ IAHP_SERVER_PORT: '40816' }, () => { throw new Error('unused'); }), '40816');
  const env = commandEnv({ IAHP_OPERATOR_SERVER: '1', PATH: '/usr/bin' }, '40816');
  assert.equal(env.IAHP_SERVER_PORT, '40816');
  assert.equal(env.IAHP_OPERATOR_SERVER, undefined);
  assert.equal(env.PATH, '/usr/bin');
  assert.throws(() => commandEnv({}, '4247'), /4247/);
  assert.throws(() => commandEnv({}, ''), /refusing port/);
});
