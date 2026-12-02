'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createAuth } = require('../src/auth');

function fakeStore() {
  const users = new Map();
  return {
    users,
    async findUserByUsername(name) { return [...users.values()].find((user) => user.username === name) || null; },
    async findUserById(id) { return users.get(id) || null; },
    async insertUser(user) { users.set(user.id, { ...user }); return user; },
    async updateDemoUserCredentials(id, username, passwordHash) {
      const user = users.get(id);
      if (!user || !user.username.startsWith('demo_') || user.role !== 'PLAYER') return false;
      Object.assign(user, { username, passwordHash });
      return true;
    },
    async saveRefreshToken() {},
  };
}

test('a demo account can register in place and keeps its user id', async () => {
  const store = fakeStore();
  const auth = createAuth({ store, secret: 'test-secret' });
  const demo = await auth.createDemo();
  const session = await auth.upgradeDemo(demo.user.id, { username: 'TuTien01', password: 'matkhau-manh' });
  assert.equal(session.user.id, demo.user.id);
  assert.equal(session.user.username, 'tutien01');
  assert.ok(session.accessToken);
  assert.ok(await bcrypt.compare('matkhau-manh', store.users.get(demo.user.id).passwordHash));
  const login = await auth.login({ username: 'tutien01', password: 'matkhau-manh' });
  assert.equal(login.user.id, demo.user.id);
  await assert.rejects(auth.upgradeDemo(demo.user.id, { username: 'khac01', password: 'matkhau-manh' }), { code: 'NOT_DEMO_ACCOUNT' });
});

test('demo upgrade rejects taken, demo_-prefixed and weak credentials', async () => {
  const store = fakeStore();
  const auth = createAuth({ store, secret: 'test-secret' });
  await auth.register({ username: 'daco123', password: 'matkhau-manh' });
  const demo = await auth.createDemo();
  await assert.rejects(auth.upgradeDemo(demo.user.id, { username: 'daco123', password: 'matkhau-manh' }), { code: 'USERNAME_TAKEN' });
  await assert.rejects(auth.upgradeDemo(demo.user.id, { username: 'demo_abc', password: 'matkhau-manh' }), { code: 'INVALID_CREDENTIALS' });
  await assert.rejects(auth.upgradeDemo(demo.user.id, { username: 'moi123', password: 'ngan' }), { code: 'INVALID_CREDENTIALS' });
  assert.ok(store.users.get(demo.user.id).username.startsWith('demo_'));
});
