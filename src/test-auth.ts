import { auth } from "./firebase";

export async function testBackendAuthentication() {
  try {
    const user = auth.currentUser;

    if (!user) {
      console.log("No user is currently logged in.");
      return;
    }

    // Get Firebase ID Token
    const idToken = await user.getIdToken(true);

    console.log("Firebase ID Token obtained successfully.");

    // Send token to Express backend
    const response = await fetch("http://localhost:3000/api/auth/me", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
    });

    const result = await response.json();

    console.log("Backend Status:", response.status);
    console.log("Backend Response:", result);

    return result;
  } catch (error) {
    console.error("Backend Authentication Test Failed:", error);
  }
}
