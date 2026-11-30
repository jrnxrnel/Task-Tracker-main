const test = require('node:test');
const assert = require('node:assert/strict');

const { createAdminGuard } = require('../server/admin');

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function createRequest(token) {
  return {
    headers: token === undefined ? {} : { 'x-admin-token': token },
    get(name) {
      return this.headers[String(name).toLowerCase()];
    },
  };
}

test('admin routes fail closed when no token is configured', () => {
  const guard = createAdminGuard(() => '');
  const res = createResponse();
  let nextCalled = false;

  guard(createRequest('anything'), res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 503);
});

test('admin routes accept the configured token', () => {
  const guard = createAdminGuard(() => 'correct-token');
  const res = createResponse();
  let nextCalled = false;

  guard(createRequest('correct-token'), res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
});

test('admin routes reject a wrong token', () => {
  const guard = createAdminGuard(() => 'correct-token');
  const res = createResponse();
  let nextCalled = false;

  guard(createRequest('wrong-token'), res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /invalid/i);
});
