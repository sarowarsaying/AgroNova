function sanitizeProviderMessage(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "The provider did not include an error description.";
  }

  return value
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted-api-key]")
    .replace(/Bearer\\s+[^\\s,}]+/gi, "Bearer [redacted]")
    .replace(/((?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token)\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^\\s,}]+)/gi, "$1[redacted]")
    .replace(/[\\r\\n]+/g, " ")
    .slice(0, 280);
}

function describeAiProviderError(error) {
  const statusValue =
    error && typeof error === "object"
      ? error.status ?? error.statusCode ?? error.response?.status
      : undefined;
  const status =
    Number.isInteger(Number(statusValue)) && Number(statusValue) > 0
      ? Number(statusValue)
      : null;
  const codeValue =
    error && typeof error === "object" ? error.code : undefined;
  const code =
    typeof codeValue === "string" && /^[a-z0-9_.-]{1,64}$/i.test(codeValue)
      ? codeValue
      : null;
  const name =
    error && typeof error === "object" && typeof error.name === "string"
      ? error.name
      : "Error";
  const rawMessage =
    error && typeof error === "object" && typeof error.message === "string"
      ? error.message
      : "";
  const safeMessage = sanitizeProviderMessage(rawMessage);
  const diagnostic = status
    ? `Gemini provider returned HTTP ${status}${code ? ` (${code})` : ""}: ${safeMessage}`
    : `Gemini provider request failed (${name}): ${safeMessage}`;

  if (status === 429) {
    return {
      status: 503,
      message: "The AI service is busy or its request quota has been reached. Please try again later.",
      diagnostic,
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status === 401 || status === 403) {
    return {
      status: 503,
      message: "The AI service rejected its credentials or permissions. The technical details are shown below.",
      diagnostic,
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status === 404) {
    return {
      status: 503,
      message: "The configured AI model or endpoint was not found. The technical details are shown below.",
      diagnostic,
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status === 400) {
    return {
      status: 502,
      message: "The AI request was rejected. The technical details are shown below.",
      diagnostic,
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status !== null && status >= 500) {
    return {
      status: 503,
      message: "The AI provider is temporarily unavailable. Please try again.",
      diagnostic,
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  return {
    status: 502,
    message: "The AI assistant could not process the request. The technical details are shown below.",
    diagnostic,
    upstreamStatus: status,
    upstreamCode: code,
    errorName: name,
  };
}

module.exports = { describeAiProviderError, sanitizeProviderMessage };
