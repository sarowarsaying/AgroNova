function createVerifiedFirebaseTokenMiddleware(firebaseAuth) {
  return async function verifyFirebaseToken(req, res, next) {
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

      const decodedToken = await firebaseAuth.verifyIdToken(idToken, true);
      if (decodedToken.email_verified !== true) {
        return res.status(403).json({
          success: false,
          error: "Email verification is required to use this endpoint.",
        });
      }

      req.user = decodedToken;
      return next();
    } catch (error) {
      console.error("FIREBASE TOKEN VERIFICATION ERROR:", error.code || error.message);
      return res.status(401).json({
        success: false,
        error: "Invalid or expired authentication token. Please log in again.",
      });
    }
  };
}

module.exports = { createVerifiedFirebaseTokenMiddleware };
