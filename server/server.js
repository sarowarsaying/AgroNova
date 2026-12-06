const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");

const { initializeApp, applicationDefault, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { describeAiProviderError } = require("./ai-provider-errors");

const { GoogleGenAI, Type } = require("@google/genai");

// GraphQL
const { registerGraphQL } = require("./graphql");
const { registerReportRoutes } = require("./reports");

dotenv.config();

const app = express();

// --------------------------------------------------
// Express Configuration
// --------------------------------------------------

app.use(cors());

app.use(express.json({ limit: "10mb" }));

// --------------------------------------------------
// Firebase Admin Initialization
// Compatible with firebase-admin v14.5.0
// --------------------------------------------------

// Render and other non-Google hosts can provide the service account as
// a secret JSON environment variable. Google-hosted environments continue
// to use Application Default Credentials.
let firebaseCredential = applicationDefault();

if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    firebaseCredential = cert(serviceAccount);
  } catch (error) {
    console.error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON:", error.message);
    process.exit(1);
  }
}

initializeApp({
  credential: firebaseCredential,
});

const firebaseAuth = getAuth();

// Register GraphQL endpoint
registerGraphQL(app, firebaseAuth);

console.log("Firebase Admin SDK initialized.");

// --------------------------------------------------
// Gemini Initialization
// --------------------------------------------------

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is missing from .env");
  process.exit(1);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// --------------------------------------------------
// Firebase JWT Verification Middleware
// --------------------------------------------------

async function verifyFirebaseToken(req, res, next) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        error: "Authentication required. Firebase ID token is missing.",
      });
    }

    const idToken = authorization.substring(7).trim();

    if (!idToken) {
      return res.status(401).json({
        success: false,
        error: "Firebase ID token is empty.",
      });
    }

    // Verify token signature, expiration and revocation status.
    const decodedToken = await firebaseAuth.verifyIdToken(idToken, true);

    // Make authenticated user information available to protected routes.
    req.user = decodedToken;

    next();
  } catch (error) {
    console.error(
      "FIREBASE TOKEN VERIFICATION ERROR:",
      error.code || error.message,
    );

    return res.status(401).json({
      success: false,
      error: "Invalid or expired authentication token. Please log in again.",
    });
  }
}

registerReportRoutes(app, firebaseAuth);

// --------------------------------------------------
// Public Server Health Check
// --------------------------------------------------

const healthCheck = (req, res) => {
  res.status(200).json({
    success: true,
    message: "AgroNova AI server is running.",
  });
};

app.get("/", healthCheck);
app.get("/healthz", healthCheck);

// --------------------------------------------------
// Authenticated User Information
// --------------------------------------------------

app.get("/api/auth/me", verifyFirebaseToken, (req, res) => {
  res.json({
    success: true,
    message: "Firebase ID token verified successfully.",
    user: {
      uid: req.user.uid,
      email: req.user.email || null,
      emailVerified: req.user.email_verified || false,
    },
  });
});

// --------------------------------------------------
// AI Problem Analysis — JWT Protected
// --------------------------------------------------

app.post("/api/ai/analyze", verifyFirebaseToken, async (req, res) => {
  try {
    const { category, type, title, description, imageBase64, imageMimeType } =
      req.body;

    if (!title || !description) {
      return res.status(400).json({
        success: false,
        error: "Title and description are required.",
      });
    }

    const prompt = `
You are an agricultural support assistant for AgroNova.

Analyze the following agricultural problem carefully.

Category: ${category || "Not specified"}
Type: ${type || "Not specified"}
Title: ${title}
Description: ${description}

${
  imageBase64
    ? `
An image of the reported agricultural problem has also been provided.

Carefully examine the image for visible:
- plant symptoms
- leaf discoloration
- spots
- lesions
- damage patterns
- pest signs
- growth abnormalities
- other visible agricultural symptoms

Use the image as supporting evidence, but do not assume that the image alone proves a diagnosis.
`
    : `
No image was provided. Base the analysis on the written information only.
`
}

Return a complete analysis.

The analysis must contain:
1. Possible problem or disease
2. Likely causes
3. Recommended next steps
4. Warning signs that require help from a qualified agriculturist or veterinarian

Important:
- Do not claim certainty from limited information.
- Mention possibilities rather than presenting an unconfirmed diagnosis as fact.
- If an image is provided, mention relevant visible symptoms when appropriate.
- Give practical and understandable advice.
- Do not recommend specific pesticide, fungicide, medicine, chemical product, or dosage.
- Complete every requested section.
`;

    const contentParts = [
      {
        text: prompt,
      },
    ];

    if (imageBase64) {
      contentParts.push({
        inlineData: {
          mimeType: imageMimeType || "image/jpeg",
          data: imageBase64,
        },
      });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",

      contents: [
        {
          role: "user",
          parts: contentParts,
        },
      ],

      config: {
        maxOutputTokens: 2500,

        thinkingConfig: {
          thinkingLevel: "minimal",
        },

        responseMimeType: "application/json",

        responseSchema: {
          type: Type.OBJECT,

          properties: {
            possibleProblem: {
              type: Type.STRING,
            },

            likelyCauses: {
              type: Type.STRING,
            },

            recommendedNextSteps: {
              type: Type.STRING,
            },

            warningSigns: {
              type: Type.STRING,
            },
          },

          required: [
            "possibleProblem",
            "likelyCauses",
            "recommendedNextSteps",
            "warningSigns",
          ],
        },
      },
    });

    console.log("FINISH REASON:", response.candidates?.[0]?.finishReason);
    console.log("USAGE:", response.usageMetadata);

    const rawText = response.text;

    if (!rawText || rawText.trim() === "") {
      return res.status(500).json({
        success: false,
        error: "AI returned an empty response.",
      });
    }

    let analysis;

    try {
      analysis = JSON.parse(rawText);
    } catch (parseError) {
      console.error("AI JSON PARSE ERROR:", parseError);
      console.error("RAW AI RESPONSE:", rawText);

      return res.status(500).json({
        success: false,
        error: "AI returned an invalid structured response.",
      });
    }

    return res.json({
      success: true,
      analysis: analysis,
    });
  } catch (error) {
    const failure = describeAiProviderError(error);

    console.error("GEMINI ANALYSIS ERROR:", {
      errorName: failure.errorName,
      upstreamStatus: failure.upstreamStatus,
      upstreamCode: failure.upstreamCode,
    });

    return res.status(failure.status).json({
      success: false,
      error: failure.message,
    });
  }
});

// --------------------------------------------------
// AI Agricultural Assistant — JWT Protected
// --------------------------------------------------

app.post("/api/ai/chat", verifyFirebaseToken, async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: "Message is required.",
      });
    }

    const contents = [];

    if (Array.isArray(history)) {
      for (const item of history) {
        if (!item?.role || !item?.text) {
          continue;
        }

        contents.push({
          role: item.role === "assistant" ? "model" : "user",
          parts: [
            {
              text: String(item.text),
            },
          ],
        });
      }
    }

    contents.push({
      role: "user",
      parts: [
        {
          text: message.trim(),
        },
      ],
    });

    const systemInstruction = `
You are AgroNova AI Agricultural Assistant.

AgroNova is an agricultural support platform for farmers and
agriculturists.

Your job is to help users understand agricultural problems in a
simple, practical and responsible way.

You can help with:
- Crop problems
- Plant symptoms
- Possible diseases
- Pest-related problems
- Soil and cultivation questions
- Weather-related agricultural concerns
- Crop care
- General farming practices
- Questions about crop growth
- Questions about prevention and monitoring

Conversation rules:
1. Use the previous conversation to understand follow-up questions.
2. If the user asks a follow-up question such as "What about during
   heavy rain?", understand what crop/problem they were previously
   discussing.
3. Do not unnecessarily ask the user to repeat information already
   provided in the conversation.
4. If important information is missing, ask a short clarifying question.
5. Do not present an uncertain diagnosis as a confirmed fact.
6. Clearly distinguish between possibilities and confirmed information.
7. Give practical and understandable guidance.
8. Consider Bangladesh agricultural conditions when relevant.
9. Do not recommend a specific pesticide, fungicide, medicine,
   chemical product, brand, or dosage.
10. If chemical treatment is discussed, advise the user to consult a
    qualified agriculturist and follow the officially approved product
    label.
11. Do not provide dangerous instructions.
12. Keep responses reasonably concise but useful.
13. Use headings or bullet points when they improve readability.
14. If symptoms could have multiple causes, explain the main
    possibilities and what information would help distinguish them.
15. If an issue appears serious or rapidly spreading, recommend
    consulting a qualified agriculturist.

Always behave as a helpful agricultural support assistant, not as a
replacement for a qualified agriculturist.
`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",

      contents: contents,

      config: {
        maxOutputTokens: 1800,

        thinkingConfig: {
          thinkingLevel: "minimal",
        },

        systemInstruction: systemInstruction,
      },
    });

    const responseText = response.text;

    if (!responseText || responseText.trim() === "") {
      return res.status(500).json({
        success: false,
        error: "AI returned an empty response.",
      });
    }

    console.log("AI CHAT RESPONSE:", responseText);
    console.log("CHAT USAGE:", response.usageMetadata);

    return res.json({
      success: true,
      response: responseText.trim(),
    });
  } catch (error) {
    const failure = describeAiProviderError(error);
    console.error("GEMINI CHAT ERROR:", {
      errorName: failure.errorName,
      upstreamStatus: failure.upstreamStatus,
      upstreamCode: failure.upstreamCode,
      diagnostic: failure.diagnostic,
    });

    return res.status(failure.status).json({
      success: false,
      error: failure.message,
      diagnostic: failure.diagnostic,
      code: failure.upstreamCode,
      providerStatus: failure.upstreamStatus,
    });
  }
});

// --------------------------------------------------
// Gemini Connection Test — JWT Protected
// --------------------------------------------------

app.get("/api/ai/test", verifyFirebaseToken, async (req, res) => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: "Say hello to AgroNova in one short sentence.",
    });

    return res.json({
      success: true,
      response: response.text,
    });
  } catch (error) {
    console.error("GEMINI TEST ERROR:", error);

    return res.status(500).json({
      success: false,
      error: "Gemini connection test failed.",
    });
  }
});
// --------------------------------------------------
// GraphQL Browser Playground
// --------------------------------------------------

app.get("/graphiql", (_req, res) => {
  res.type("html").send(`
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>AgroNova GraphQL Playground</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            max-width: 1100px;
            margin: 30px auto;
            padding: 0 20px;
            color: #183b2a;
          }
          h1 { color: #168344; }
          textarea {
            width: 100%;
            min-height: 180px;
            box-sizing: border-box;
            padding: 14px;
            font: 15px monospace;
            border: 1px solid #bbb;
            border-radius: 8px;
          }
          button {
            margin: 12px 0;
            padding: 11px 22px;
            color: white;
            background: #168344;
            border: 0;
            border-radius: 7px;
            cursor: pointer;
            font-size: 16px;
          }
          pre {
            padding: 16px;
            background: #f2f5f3;
            border-radius: 8px;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }
        </style>
      </head>
      <body>
        <h1>AgroNova GraphQL Playground</h1>
        <p>Endpoint: <code>http://localhost:3000/graphql</code></p>

        <textarea id="query">query {
  serverInfo {
    name
    status
  }
}</textarea>

        <br />
        <button id="run">Run Query</button>
        <h2>Response</h2>
        <pre id="response">Query result will appear here.</pre>

        <script>
          document.getElementById("run").addEventListener("click", async () => {
            const responseBox = document.getElementById("response");
            const query = document.getElementById("query").value;

            responseBox.textContent = "Running query...";

            try {
              const response = await fetch("/graphql", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Accept": "application/json"
                },
                body: JSON.stringify({ query })
              });

              const result = await response.json();
              responseBox.textContent = JSON.stringify(result, null, 2);
            } catch (error) {
              responseBox.textContent = "Request failed: " + error.message;
            }
          });
        </script>
      </body>
    </html>
  `);
});
// --------------------------------------------------
// Start Server
// --------------------------------------------------

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`AgroNova AI server running on port ${PORT}`);
});
