async function syncPrivateProfile(db, uid, userRecord) {
  if (!userRecord || typeof userRecord.email !== "string" || !userRecord.email) {
    const error = new Error("The authenticated account has no email address.");
    error.code = "missing-email";
    throw error;
  }

  await db.collection("privateProfiles").doc(uid).set(
    {
      email: userRecord.email,
      emailVerified: userRecord.emailVerified === true,
    },
    { merge: true },
  );
}

module.exports = { syncPrivateProfile };
