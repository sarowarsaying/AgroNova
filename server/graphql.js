const { buildSchema } = require("graphql");
const { createHandler } = require("graphql-http/lib/use/express");
const { getFirestore } = require("firebase-admin/firestore");

// --------------------------------------------------
// Firestore
// --------------------------------------------------


// --------------------------------------------------
// GraphQL Schema
// --------------------------------------------------

const schema = buildSchema(`
  type ServerInfo {
    name: String!
    status: String!
  }

  type User {
    uid: ID!
    email: String
    emailVerified: Boolean!
  }

  type AIAnalysis {
    possibleProblem: String
    likelyCauses: [String]
    recommendedNextSteps: [String]
    warningSigns: [String]
  }

  type ProblemLocation {
    latitude: Float
    longitude: Float
  }

  type Problem {
    id: ID!
    category: String
    type: String
    cropName: String
    title: String
    description: String
    username: String
    submittedBy: String
    reporterName: String
    imageUri: String
    problemDate: String
    createdAt: String
    aiAnalysis: AIAnalysis
    location: ProblemLocation
  }

  type Query {
    serverInfo: ServerInfo!
    me: User!
    myProblems(limit: Int = 20): [Problem!]!
  }
`);

// --------------------------------------------------
// Firebase Authentication
// --------------------------------------------------

async function getAuthenticatedUser(context) {
  const authorization = context.authorization;

  if (!authorization || !authorization.startsWith("Bearer ")) {
    throw new Error("Authentication required. Firebase ID token is missing.");
  }

  const idToken = authorization.substring(7).trim();

  if (!idToken) {
    throw new Error("Firebase ID token is empty.");
  }

  try {
    return await context.firebaseAuth.verifyIdToken(idToken, true);
  } catch (error) {
    console.error(
      "GRAPHQL AUTH ERROR:",
      error.code || error.message
    );

    throw new Error("Invalid or expired Firebase ID token.");
  }
}

// --------------------------------------------------
// Firestore Timestamp Conversion
// --------------------------------------------------

function convertTimestamp(timestamp) {
  if (!timestamp) return null;

  if (typeof timestamp.toDate === "function") {
    return timestamp.toDate().toISOString();
  }

  if (timestamp instanceof Date) {
    return timestamp.toISOString();
  }

  return null;
}

// --------------------------------------------------
// GraphQL Resolvers
// --------------------------------------------------

const root = {
  serverInfo: () => ({
    name: "AgroNova",
    status: "running",
  }),

  me: async (_args, context) => {
    const user = await getAuthenticatedUser(context);

    return {
      uid: user.uid,
      email: user.email || null,
      emailVerified: user.email_verified || false,
    };
  },

  myProblems: async (args, context) => {
    const user = await getAuthenticatedUser(context);

    const requestedLimit = Number(args.limit) || 20;
    const limit = Math.min(Math.max(requestedLimit, 1), 50);

    // Initialize Firestore after Firebase Admin initialization.
    const db = getFirestore();

    const snapshot = await db
      .collection("problems")
      .where("userId", "==", user.uid)
      .get();

    const problems = snapshot.docs.map((document) => {
      const data = document.data();

      return {
        id: document.id,
        ...data,
        createdAt: convertTimestamp(data.createdAt),
      };
    });

    problems.sort((a, b) => {
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    });

    return problems.slice(0, limit);
  },
};

// --------------------------------------------------
// Register GraphQL Endpoint
// --------------------------------------------------

function registerGraphQL(app, firebaseAuth) {
  app.all(
    "/graphql",
    createHandler({
      schema,
      rootValue: root,

      context(req) {
        return {
          authorization: req.headers.authorization || null,
          firebaseAuth,
        };
      },
    })
  );

  console.log("GraphQL endpoint registered at /graphql");
}

module.exports = { registerGraphQL };
