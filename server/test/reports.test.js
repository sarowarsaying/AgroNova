const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { PassThrough } = require("node:stream");

function createFirestoreStub() {
  return {
    collection(name) {
      return {
        doc() {
          return {
            async get() {
              return {
                exists: name === "publicProfiles",
                data: () => ({ displayName: "Report Test", username: "report_test" }),
              };
            },
          };
        },
        where() {
          return {
            limit() {
              return {
                async get() {
                  return {
                    docs: [
                      {
                        id: "problem-1",
                        data: () => ({
                          title: "Test report",
                          description: "Test description",
                          createdAt: {
                            toMillis: () => 1,
                            toDate: () => new Date("2026-01-01T00:00:00Z"),
                          },
                        }),
                      },
                    ],
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

function createResponse() {
  const response = new PassThrough();
  response.statusCode = 200;
  response.headers = {};
  response.setHeader = (name, value) => {
    response.headers[name.toLowerCase()] = value;
  };
  response.status = (code) => {
    response.statusCode = code;
    return response;
  };
  response.json = (value) => {
    response.body = value;
    return response.end(JSON.stringify(value));
  };
  return response;
}

test("authenticated problem report endpoint streams a valid PDF attachment", async () => {
  const firestoreModulePath = require.resolve("firebase-admin/firestore");
  const priorFirestoreModule = require.cache[firestoreModulePath];
  require.cache[firestoreModulePath] = {
    id: firestoreModulePath,
    filename: firestoreModulePath,
    loaded: true,
    exports: { getFirestore: createFirestoreStub },
  };

  let verifyHandler;
  let routeHandler;
  try {
    const { registerReportRoutes } = require("../reports");
    registerReportRoutes(
      {
        get(path, ...handlers) {
          assert.equal(path, "/api/reports/my-problems");
          verifyHandler = handlers[0];
          routeHandler = handlers[handlers.length - 1];
        },
      },
      {
        async verifyIdToken(token) {
          assert.equal(token, "test-id-token");
          return { uid: "test-user", email: "test@example.test", email_verified: true };
        },
      },
    );
  } finally {
    if (priorFirestoreModule) require.cache[firestoreModulePath] = priorFirestoreModule;
    else delete require.cache[firestoreModulePath];
  }

  assert.equal(typeof routeHandler, "function");
  const response = createResponse();
  const end = once(response, "end");
  const chunks = [];
  response.on("data", (chunk) => chunks.push(chunk));
  const request = {
    headers: { authorization: "Bearer test-id-token" },
  };
  let routePromise;
  await verifyHandler(request, response, () => {
    routePromise = routeHandler(request, response, () => {});
  });
  await routePromise;
  await end;

  const buffer = Buffer.concat(chunks);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /application\/pdf/);
  assert.match(response.headers["content-disposition"], /attachment/);
  assert.equal(buffer.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(buffer.length > 100);
});
