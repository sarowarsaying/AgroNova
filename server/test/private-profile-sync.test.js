const assert = require("node:assert/strict");
const { test } = require("node:test");
const { syncPrivateProfile } = require("../private-profile-sync");

function createFirestoreStub() {
  const writes = [];
  const documents = new Map();
  const db = {
    collection(name) {
      return {
        doc(uid) {
          return {
            async set(data, options) {
              writes.push({ name, uid, data, options });
              const key = `${name}/${uid}`;
              documents.set(key, {
                ...documents.get(key),
                ...data,
              });
            },
          };
        },
      };
    },
  };

  return { db, documents, writes };
}

test("private profile sync creates a missing document and preserves other fields", async () => {
  const { db, documents, writes } = createFirestoreStub();

  await syncPrivateProfile(db, "user-1", {
    email: "verified@example.test",
    emailVerified: true,
  });

  assert.deepEqual(writes, [
    {
      name: "privateProfiles",
      uid: "user-1",
      data: {
        email: "verified@example.test",
        emailVerified: true,
      },
      options: { merge: true },
    },
  ]);
  assert.deepEqual(documents.get("privateProfiles/user-1"), {
    email: "verified@example.test",
    emailVerified: true,
  });

  documents.set("privateProfiles/user-1", {
    phoneNumber: "+15550000001",
    phoneVerified: true,
  });
  await syncPrivateProfile(db, "user-1", {
    email: "updated@example.test",
    emailVerified: false,
  });

  assert.deepEqual(documents.get("privateProfiles/user-1"), {
    phoneNumber: "+15550000001",
    phoneVerified: true,
    email: "updated@example.test",
    emailVerified: false,
  });
});

test("private profile sync rejects records without an email", async () => {
  const { db, writes } = createFirestoreStub();

  await assert.rejects(
    syncPrivateProfile(db, "user-1", { emailVerified: true }),
    { code: "missing-email" },
  );
  assert.equal(writes.length, 0);
});
