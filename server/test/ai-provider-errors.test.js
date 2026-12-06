const assert = require("node:assert/strict");
const { test } = require("node:test");
const { describeAiProviderError } = require("../ai-provider-errors");

test("AI provider rate limits return a retryable public error and safe diagnostics", () => {
  const failure = describeAiProviderError({
    name: "ApiError",
    status: 429,
    code: "RESOURCE_EXHAUSTED",
    message: "sensitive provider request details",
  });

  assert.equal(failure.status, 503);
  assert.match(failure.message, /busy/);
  assert.equal(failure.upstreamStatus, 429);
  assert.equal(failure.upstreamCode, "RESOURCE_EXHAUSTED");
  assert.equal(failure.errorName, "ApiError");
  assert.equal("message" in failure, true);
  assert.equal(failure.message.includes("sensitive"), false);
});

test("AI provider configuration errors do not expose upstream messages", () => {
  const failure = describeAiProviderError({
    status: 404,
    message: "private upstream details",
  });

  assert.equal(failure.status, 503);
  assert.equal(failure.upstreamStatus, 404);
  assert.equal(failure.upstreamCode, null);
  assert.equal(failure.message.includes("private"), false);
});

test("unknown AI provider errors map to a safe bad-gateway response", () => {
  const failure = describeAiProviderError(new Error("private details"));

  assert.equal(failure.status, 502);
  assert.equal(failure.upstreamStatus, null);
  assert.equal(failure.message.includes("private"), false);
});
