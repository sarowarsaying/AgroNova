const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  createVerifiedFirebaseTokenMiddleware,
} = require("../auth-middleware");

function responseRecorder() {
  return {
    statusCode: null,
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

test("verified Firebase users pass protected API middleware", async () => {
  const firebaseAuth = {
    async verifyIdToken() {
      return { uid: "verified-user", email_verified: true };
    },
  };
  const middleware = createVerifiedFirebaseTokenMiddleware(firebaseAuth);
  const req = { headers: { authorization: "Bearer emulator-test-token" } };
  const res = responseRecorder();
  let calledNext = false;

  await middleware(req, res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, true);
  assert.equal(req.user.uid, "verified-user");
  assert.equal(res.statusCode, null);
});

test("unverified Firebase users are rejected by protected API middleware", async () => {
  const firebaseAuth = {
    async verifyIdToken() {
      return { uid: "unverified-user", email_verified: false };
    },
  };
  const middleware = createVerifiedFirebaseTokenMiddleware(firebaseAuth);
  const req = { headers: { authorization: "Bearer emulator-test-token" } };
  const res = responseRecorder();
  let calledNext = false;

  await middleware(req, res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, false);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /Email verification is required/);
});
