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

  if (status === 429) {
    return {
      status: 503,
      message: "The AI service is busy. Please wait a moment and try again.",
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status === 401 || status === 403 || status === 404) {
    return {
      status: 503,
      message:
        "The AI service is temporarily unavailable. Please try again later.",
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  if (status !== null && status >= 500) {
    return {
      status: 503,
      message: "The AI provider is temporarily unavailable. Please try again.",
      upstreamStatus: status,
      upstreamCode: code,
      errorName: name,
    };
  }

  return {
    status: 502,
    message: "The AI assistant could not process the request. Please try again.",
    upstreamStatus: status,
    upstreamCode: code,
    errorName: name,
  };
}

module.exports = { describeAiProviderError };
