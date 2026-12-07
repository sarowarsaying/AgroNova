const publicProfileFields = new Set([
  "uid",
  "username",
  "normalizedUsername",
  "displayName",
  "name",
  "role",
  "createdAt",
  "photoURL",
  "bio",
]);

const privateProfileFields = new Set([
  "email",
  "emailVerified",
  "phoneNumber",
  "phoneVerified",
  "phoneVerifiedAt",
]);

const publicProblemFields = new Set([
  "publicSchemaVersion",
  "userId",
  "category",
  "type",
  "cropName",
  "title",
  "description",
  "username",
  "submittedBy",
  "reporterName",
  "imageUri",
  "aiAnalysis",
  "riceDiseasePrediction",
  "locationApprox",
  "problemDate",
  "createdAt",
  "updatedAt",
]);

function findUnsupportedPublicProfileFields(profile) {
  return Object.keys(profile || {})
    .filter(
      (field) =>
        !publicProfileFields.has(field) && !privateProfileFields.has(field),
    )
    .sort();
}

function buildPublicProfile(existing, canonical) {
  const preserved = {};
  for (const field of publicProfileFields) {
    if (Object.prototype.hasOwnProperty.call(existing || {}, field)) {
      preserved[field] = existing[field];
    }
  }
  return { ...preserved, ...canonical };
}

function buildPublicProblem(problem) {
  const projection = {};
  for (const field of publicProblemFields) {
    if (
      Object.prototype.hasOwnProperty.call(problem || {}, field) &&
      field !== "locationApprox" &&
      problem[field] !== undefined
    ) {
      projection[field] = problem[field];
    }
  }
  const approximateLocation = problem?.locationApprox;
  if (
    approximateLocation &&
    Number.isInteger(approximateLocation.latitudeE2) &&
    approximateLocation.latitudeE2 >= -9000 &&
    approximateLocation.latitudeE2 <= 9000 &&
    Number.isInteger(approximateLocation.longitudeE2) &&
    approximateLocation.longitudeE2 >= -18000 &&
    approximateLocation.longitudeE2 <= 18000
  ) {
    projection.locationApprox = {
      latitudeE2: approximateLocation.latitudeE2,
      longitudeE2: approximateLocation.longitudeE2,
    };
  }
  projection.publicSchemaVersion = 2;
  return projection;
}

function createUserOutcomeSummary() {
  return {
    scanned: 0,
    migrated: 0,
    skipped: 0,
    conflicted: 0,
    wouldMigrate: 0,
    outcomes: [],
  };
}

function recordUserOutcome(summary, uid, outcome) {
  summary.scanned += 1;
  const classification =
    outcome.status === "wouldMigrate" ? "skipped" : outcome.status;
  if (!["migrated", "skipped", "conflicted"].includes(classification)) {
    throw new Error(`Unknown migration outcome: ${outcome.status}`);
  }

  summary[classification] += 1;
  if (outcome.status === "wouldMigrate") summary.wouldMigrate += 1;
  summary.outcomes.push({
    uid,
    classification,
    reason: outcome.reason,
    ...(outcome.fields ? { fields: outcome.fields } : {}),
  });
}

module.exports = {
  buildPublicProfile,
  buildPublicProblem,
  createUserOutcomeSummary,
  findUnsupportedPublicProfileFields,
  recordUserOutcome,
};
