const { applicationDefault, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const {
  FieldPath,
  FieldValue,
  getFirestore,
} = require("firebase-admin/firestore");
const { buildPublicProblem } = require("./profile-migration-utils");
const {
  buildPublicProfile,
  createUserOutcomeSummary,
  findUnsupportedPublicProfileFields,
  recordUserOutcome,
} = require("./profile-migration-utils");

const args = process.argv.slice(2);
const projectIdArg = args.find((arg) => arg.startsWith("--project-id="));
const projectId = projectIdArg?.slice("--project-id=".length);
const apply = args.includes("--apply");
const confirmProjectArg = args.find((arg) => arg.startsWith("--confirm-project-id="));
const confirmedProjectId = confirmProjectArg?.slice("--confirm-project-id=".length);
const backupReferenceArg = args.find((arg) => arg.startsWith("--backup-reference="));
const backupReference = backupReferenceArg?.slice("--backup-reference=".length);

if (args.includes("--help")) {
  console.log(
    "Dry run: node scripts/migrate-profile-schema.js --project-id=<project-id>\n" +
      "Apply:   node scripts/migrate-profile-schema.js --project-id=<project-id> " +
    "--apply --confirm-project-id=<same-project-id> " +
    "--backup-reference=<verified-backup-reference>",
  );
  process.exit(0);
}

if (!projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
  console.error("An explicit valid --project-id is required.");
  process.exit(2);
}

if (apply && confirmedProjectId !== projectId) {
  console.error("Applying requires --confirm-project-id to exactly match --project-id.");
  process.exit(2);
}

if (apply && (!backupReference || backupReference.trim().length < 8)) {
  console.error("Applying requires a verified --backup-reference (minimum 8 characters).");
  process.exit(2);
}

const app = initializeApp({
  credential: applicationDefault(),
  projectId,
});
const db = getFirestore(app);
const auth = getAuth(app);
const pageSize = 100;

function isValidUsername(value) {
  return typeof value === "string" && /^[a-z0-9_]{3,30}$/.test(value);
}

function fallbackUsername(uid) {
  const suffix = uid.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(-24);
  return `user_${suffix || "account"}`;
}

async function migrateOne(legacyDoc) {
  const uid = legacyDoc.id;
  const legacy = legacyDoc.data();
  let authUser;

  try {
    authUser = await auth.getUser(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      return { status: "conflicted", reason: "missing-auth-user" };
    }
    throw error;
  }

  if (!authUser.email) {
    return { status: "conflicted", reason: "missing-auth-email" };
  }

  const publicRef = db.collection("publicProfiles").doc(uid);
  const privateRef = db.collection("privateProfiles").doc(uid);
  const applicationRef = db.collection("agriculturistApplications").doc(uid);

  const result = await db.runTransaction(async (transaction) => {
    const [publicSnapshot, privateSnapshot, applicationSnapshot] =
      await Promise.all([
        transaction.get(publicRef),
        transaction.get(privateRef),
        transaction.get(applicationRef),
      ]);

    const existingPublic = publicSnapshot.exists ? publicSnapshot.data() : {};
    const unsupportedFields =
      findUnsupportedPublicProfileFields(existingPublic);
    if (unsupportedFields.length > 0) {
      return {
        status: "conflicted",
        reason: "unsupported-public-profile-fields",
        fields: unsupportedFields,
      };
    }

    let username = existingPublic.username || legacy.username;
    if (typeof username === "string") username = username.trim();
    if (!isValidUsername(username)) username = fallbackUsername(uid);
    const normalizedUsername = username.toLowerCase();
    const usernameRef = db.collection("usernames").doc(normalizedUsername);
    const usernameSnapshot = await transaction.get(usernameRef);

    if (usernameSnapshot.exists && usernameSnapshot.data().uid !== uid) {
      return {
        status: "conflicted",
        reason: "username-reserved-by-another-uid",
      };
    }

    const displayName =
      existingPublic.displayName ||
      (typeof legacy.name === "string" ? legacy.name.trim() : "") ||
      authUser.displayName ||
      authUser.email.split("@")[0];
    const publicProfile = buildPublicProfile(existingPublic, {
      uid,
      username,
      normalizedUsername,
      displayName,
      name: existingPublic.name || displayName,
      role: authUser.customClaims?.role === "agriculturist"
        ? "agriculturist"
        : "farmer",
      ...(existingPublic.createdAt || legacy.createdAt
        ? { createdAt: existingPublic.createdAt || legacy.createdAt }
        : { createdAt: FieldValue.serverTimestamp() }),
    });
    const existingPrivate = privateSnapshot.exists ? privateSnapshot.data() : {};
    const privateProfile = {
      email: authUser.email,
      emailVerified: authUser.emailVerified,
      phoneNumber: authUser.phoneNumber || null,
      phoneVerified: Boolean(authUser.phoneNumber),
      createdAt: existingPrivate.createdAt || FieldValue.serverTimestamp(),
      ...(authUser.phoneNumber
        ? {
            phoneVerifiedAt:
              existingPrivate.phoneVerifiedAt || FieldValue.serverTimestamp(),
          }
        : { phoneVerifiedAt: FieldValue.delete() }),
    };
    const application =
      legacy.role === "agriculturist" && !applicationSnapshot.exists
        ? {
            uid,
            requestedRole: "agriculturist",
            status: "pending",
            displayName,
            createdAt: FieldValue.serverTimestamp(),
          }
        : null;

    if (!apply) {
      const needsMigration =
        !publicSnapshot.exists ||
        !privateSnapshot.exists ||
        !usernameSnapshot.exists ||
        !existingPublic.normalizedUsername ||
        existingPublic.role !== publicProfile.role ||
        ["email", "phoneNumber", "phoneVerified", "emailVerified", "phoneVerifiedAt"]
          .some((field) => Object.prototype.hasOwnProperty.call(existingPublic, field)) ||
        existingPrivate.email !== privateProfile.email ||
        existingPrivate.emailVerified !== privateProfile.emailVerified ||
        existingPrivate.phoneNumber !== privateProfile.phoneNumber ||
        existingPrivate.phoneVerified !== privateProfile.phoneVerified;
      return needsMigration || application
        ? { status: "wouldMigrate", reason: "profile-schema-change" }
        : { status: "skipped", reason: "already-current" };
    }

    if (!usernameSnapshot.exists) {
      transaction.create(usernameRef, {
        uid,
        username,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.set(publicRef, publicProfile);
    transaction.set(privateRef, privateProfile, { merge: true });
    if (application) transaction.create(applicationRef, application);
    return {
      status: "migrated",
      reason: application ? "profile-and-application-created" : "profile-migrated",
      createdApplication: Boolean(application),
      preservedPublicFields: Object.fromEntries(
        ["name", "photoURL", "bio"]
          .filter((field) =>
            Object.prototype.hasOwnProperty.call(existingPublic, field),
          )
          .map((field) => [field, existingPublic[field]]),
      ),
    };
  });

  if (result.status === "conflicted") return result;

  if (apply && ["migrated", "skipped"].includes(result.status)) {
    const [publicSnapshot, privateSnapshot] = await Promise.all([
      publicRef.get(),
      privateRef.get(),
    ]);
    const normalizedUsername = publicSnapshot.data()?.normalizedUsername;
    const reservationSnapshot =
      typeof normalizedUsername === "string"
        ? await db.collection("usernames").doc(normalizedUsername).get()
        : null;

    if (
      !publicSnapshot.exists ||
      typeof normalizedUsername !== "string" ||
      publicSnapshot.data().uid !== uid ||
      !privateSnapshot.exists ||
      privateSnapshot.data().email !== authUser.email ||
      privateSnapshot.data().emailVerified !== authUser.emailVerified ||
      !reservationSnapshot?.exists ||
      reservationSnapshot.data().uid !== uid
    ) {
      throw new Error("Post-migration profile validation failed.");
    }

    for (const [field, expectedValue] of Object.entries(
      result.preservedPublicFields || {},
    )) {
      if (publicSnapshot.data()[field] !== expectedValue) {
        throw new Error("Post-migration public field preservation failed.");
      }
    }

    if (result.createdApplication) {
      const applicationSnapshot = await applicationRef.get();
      if (
        !applicationSnapshot.exists ||
        applicationSnapshot.data().status !== "pending" ||
        applicationSnapshot.data().uid !== uid
      ) {
        throw new Error("Post-migration application validation failed.");
      }
    }
  }

  return {
    status: result.status,
    reason: result.reason,
    ...(result.createdApplication ? { createdApplication: true } : {}),
    ...(legacy.role === "agriculturist"
      ? { applicantReviewRequired: true }
      : {}),
  };
}

function validLegacyLocation(location) {
  return location
    && typeof location.latitude === "number"
    && Number.isFinite(location.latitude)
    && location.latitude >= -90
    && location.latitude <= 90
    && typeof location.longitude === "number"
    && Number.isFinite(location.longitude)
    && location.longitude >= -180
    && location.longitude <= 180;
}

async function migrateProblemLocation(problemDoc, counts) {
  const problemRef = problemDoc.ref;
  const preciseRef = db.collection("privateProblemLocations").doc(problemDoc.id);
  const publicProblemRef = db.collection("publicProblems").doc(problemDoc.id);

  const result = await db.runTransaction(async (transaction) => {
    const [currentProblemSnapshot, preciseSnapshot, publicProblemSnapshot] = await Promise.all([
      transaction.get(problemRef),
      transaction.get(preciseRef),
      transaction.get(publicProblemRef),
    ]);

    if (!currentProblemSnapshot.exists) return "missing";
    const currentProblem = currentProblemSnapshot.data();
    const location = currentProblem.location;
    const hasLegacyLocation = Object.prototype.hasOwnProperty.call(
      currentProblem,
      "location",
    );
    const hasPreciseLocation = validLegacyLocation(location);

    if (hasLegacyLocation && location != null && !hasPreciseLocation) {
      if (apply && currentProblem.publicSchemaVersion === 2) {
        transaction.update(problemRef, { publicSchemaVersion: 1 });
      }
      if (apply) {
        transaction.set(publicProblemRef, buildPublicProblem(currentProblem));
        return "invalidLocationProjected";
      }
      return "invalidLocation";
    }

    if (hasPreciseLocation) {
      const ownerUid = currentProblem.userId;
      if (typeof ownerUid !== "string" || !ownerUid) {
        if (apply && currentProblem.publicSchemaVersion === 2) {
          transaction.update(problemRef, { publicSchemaVersion: 1 });
        }
        if (apply) {
          transaction.set(publicProblemRef, buildPublicProblem(currentProblem));
          return "missingOwnerProjected";
        }
        return "missingOwner";
      }
      if (preciseSnapshot.exists) {
        const precise = preciseSnapshot.data();
        if (
          precise.ownerUid !== ownerUid ||
          precise.latitude !== location.latitude ||
          precise.longitude !== location.longitude
        ) {
          if (apply && currentProblem.publicSchemaVersion === 2) {
            transaction.update(problemRef, { publicSchemaVersion: 1 });
          }
          if (apply) {
            transaction.set(publicProblemRef, buildPublicProblem(currentProblem));
            return "locationConflictProjected";
          }
          return "locationConflict";
        }
      }
    }

    if (
      !hasLegacyLocation &&
      currentProblem.publicSchemaVersion === 2 &&
      publicProblemSnapshot.exists
    ) {
      return "current";
    }

    if (!apply) return "wouldMigrate";

    if (hasPreciseLocation && !preciseSnapshot.exists) {
      transaction.create(preciseRef, {
        ownerUid: currentProblem.userId,
        latitude: location.latitude,
        longitude: location.longitude,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    const updates = { publicSchemaVersion: 2 };
    if (hasLegacyLocation) updates.location = FieldValue.delete();
    if (hasPreciseLocation) {
      updates.locationApprox = {
        latitudeE2: Math.round(location.latitude * 100),
        longitudeE2: Math.round(location.longitude * 100),
      };
    }
    if (
      currentProblem.publicSchemaVersion !== 2 ||
      hasLegacyLocation ||
      hasPreciseLocation
    ) {
      transaction.update(problemRef, updates);
    }
    transaction.set(
      publicProblemRef,
      buildPublicProblem({ ...currentProblem, ...updates }),
    );
    return hasPreciseLocation
      ? "migratedLocation"
      : hasLegacyLocation || currentProblem.publicSchemaVersion !== 2
        ? "migratedSchema"
        : "publicProjectionCreated";
  });

  counts.publicProblemsScanned++;
  const conflictReason = result.replace(/Projected$/, "");
  if (
    result === "wouldMigrate" ||
    ["locationConflict", "invalidLocation", "missingOwner"].includes(conflictReason)
  ) {
    counts.publicProblemsWouldWrite++;
  }
  const projectionWritten =
    result === "publicProjectionCreated" ||
    result === "migratedLocation" ||
    result === "migratedSchema" ||
    result.endsWith("Projected");
  if (projectionWritten) counts.publicProblemsWritten++;
  if (result === "wouldMigrate") counts.problemLocationsWouldMigrate++;
  if (result === "migratedLocation" || result === "migratedSchema") {
    counts.problemLocationsMigrated++;
  }
  if (apply && projectionWritten) {
    const [problemSnapshot, preciseSnapshot, publicProblemSnapshot] = await Promise.all([
      problemRef.get(),
      preciseRef.get(),
      publicProblemRef.get(),
    ]);
    const currentProblem = problemSnapshot.data();
    const precise = preciseSnapshot.data();
    const location = problemDoc.data().location;
    const projection = publicProblemSnapshot.data();
    const conflictedProjection = result.endsWith("Projected");
    if (
      !problemSnapshot.exists ||
      !publicProblemSnapshot.exists ||
      (!conflictedProjection &&
        (currentProblem.publicSchemaVersion !== 2 ||
          Object.prototype.hasOwnProperty.call(currentProblem || {}, "location"))) ||
      Object.prototype.hasOwnProperty.call(projection || {}, "location") ||
      projection.userId !== currentProblem.userId ||
      projection.publicSchemaVersion !== 2 ||
      projection.title !== currentProblem.title ||
      projection.description !== currentProblem.description ||
      projection.createdAt?.toMillis?.() !==
        currentProblem.createdAt?.toMillis?.() ||
      (!conflictedProjection &&
        validLegacyLocation(location) &&
        (!preciseSnapshot.exists ||
          precise.ownerUid !== currentProblem.userId ||
          precise.latitude !== location.latitude ||
          precise.longitude !== location.longitude ||
          currentProblem.locationApprox?.latitudeE2 !==
            Math.round(location.latitude * 100) ||
          currentProblem.locationApprox?.longitudeE2 !==
            Math.round(location.longitude * 100)))
    ) {
      throw new Error("Post-migration problem-location validation failed.");
    }
  }
  if (["locationConflict", "invalidLocation", "missingOwner"].includes(conflictReason)) {
    counts.problemLocationConflicts.push({
      problemId: problemDoc.id,
      reason: conflictReason,
    });
  }
}

async function main() {
  const counts = {
    createdApplications: 0,
    publicProblemsScanned: 0,
    publicProblemsWouldWrite: 0,
    publicProblemsWritten: 0,
    problemLocationsScanned: 0,
    problemLocationsWouldMigrate: 0,
    problemLocationsMigrated: 0,
    problemLocationConflicts: [],
  };
  const userOutcomes = createUserOutcomeSummary();
  let lastDocument = null;

  while (true) {
    let page = db.collection("users").orderBy(FieldPath.documentId()).limit(pageSize);
    if (lastDocument) page = page.startAfter(lastDocument);
    const snapshot = await page.get();
    if (snapshot.empty) break;

    for (const legacyDoc of snapshot.docs) {
      let outcome;
      try {
        outcome = await migrateOne(legacyDoc);
      } catch (error) {
        outcome = {
          status: "conflicted",
          reason: error.code || "migration-operation-failed",
        };
      }
      recordUserOutcome(userOutcomes, legacyDoc.id, outcome);
      if (outcome.createdApplication) counts.createdApplications++;
    }
    lastDocument = snapshot.docs[snapshot.docs.length - 1];
  }

  lastDocument = null;
  while (true) {
    let page = db.collection("problems").orderBy(FieldPath.documentId()).limit(pageSize);
    if (lastDocument) page = page.startAfter(lastDocument);
    const snapshot = await page.get();
    if (snapshot.empty) break;

    for (const problemDoc of snapshot.docs) {
      counts.problemLocationsScanned++;
      await migrateProblemLocation(problemDoc, counts);
    }
    lastDocument = snapshot.docs[snapshot.docs.length - 1];
  }

  console.log(`${apply ? "Migration" : "Dry run"} complete.`);
  console.log(`Project: ${projectId}`);
  console.log(`Backup reference supplied: ${apply ? "yes" : "not required for dry run"}`);
  console.log(
    JSON.stringify(
      {
        ...counts,
        users: userOutcomes,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("Profile migration failed:", error.code || error.message);
  process.exitCode = 1;
});
