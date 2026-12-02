import { useState } from "react";
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { router, useLocalSearchParams } from "expo-router";

import {
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";

import { auth, db } from "@/firebase";

export default function LoginScreen() {
  const { redirect } = useLocalSearchParams<{
    redirect?: string;
  }>();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);

  const navigateAfterLogin = () => {
    if (redirect === "/profile") {
      router.replace("/profile");
    } else {
      router.replace("/");
    }
  };

  const handleLogin = async () => {
    setErrorMessage("");
    setVerificationPending(false);

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setErrorMessage("Please enter your email and password.");
      return;
    }

    if (!cleanEmail.includes("@")) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    try {
      setLoading(true);

      // STEP 1: Firebase authentication
      const userCredential = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        password,
      );

      const user = userCredential.user;

      // STEP 2: Refresh user information
      await reload(user);

      // STEP 3: Email verification is still required
      if (!user.emailVerified) {
        await signOut(auth);

        setVerificationPending(true);
        setErrorMessage(
          "Your email is not verified. Please resend the verification email and verify your account.",
        );

        return;
      }

      // STEP 4: Retrieve or create the Firestore profile
      const userDocRef = doc(db, "users", user.uid);
      const userDoc = await getDoc(userDocRef);

      if (!userDoc.exists()) {
        // Legacy account recovery:
        // Create a basic profile with farmer as the default role.
        await setDoc(userDocRef, {
          name: user.displayName || cleanEmail.split("@")[0],
          email: user.email || cleanEmail,
          phoneNumber: user.phoneNumber || null,
          phoneVerified: user.phoneNumber ? true : false,
          role: "farmer",
          createdAt: serverTimestamp(),
          profileRecoveredAt: serverTimestamp(),
        });
      }

      // STEP 5: Successful login
      // Phone verification is optional and does not block login.
      navigateAfterLogin();
    } catch (error: any) {
      console.log("LOGIN ERROR:", error);

      if (auth.currentUser) {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.log("SIGN OUT ERROR:", signOutError);
        }
      }

      if (
        error.code === "auth/invalid-credential" ||
        error.code === "auth/user-not-found" ||
        error.code === "auth/wrong-password"
      ) {
        setErrorMessage("Invalid email or password.");
      } else if (error.code === "auth/invalid-email") {
        setErrorMessage("Please enter a valid email address.");
      } else if (error.code === "auth/too-many-requests") {
        setErrorMessage("Too many attempts. Please try again later.");
      } else if (error.code === "auth/network-request-failed") {
        setErrorMessage(
          "Network error. Please check your internet connection.",
        );
      } else if (
        error.code === "permission-denied" ||
        error.code === "firestore/permission-denied"
      ) {
        setErrorMessage(
          "Unable to access or create your profile. Please check Firestore Rules.",
        );
      } else {
        setErrorMessage(
          error.message || "Something went wrong. Please try again.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // RESEND EMAIL VERIFICATION
  const handleResendVerification = async () => {
    setErrorMessage("");

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setErrorMessage("Please enter your email and password first.");
      return;
    }

    try {
      setLoading(true);

      const userCredential = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        password,
      );

      const user = userCredential.user;

      await reload(user);

      if (user.emailVerified) {
        await signOut(auth);

        setVerificationPending(false);
        setErrorMessage("Your email is already verified. Please login again.");

        return;
      }

      await sendEmailVerification(user);
      await signOut(auth);

      setVerificationPending(true);

      Alert.alert(
        "Verification Email Sent",
        "Please check your inbox and spam folder. Open the verification link, then return to AgroNova and login again.",
      );
    } catch (error: any) {
      console.log("RESEND VERIFICATION ERROR:", error);

      if (auth.currentUser) {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.log("SIGN OUT ERROR:", signOutError);
        }
      }

      if (error.code === "auth/too-many-requests") {
        setErrorMessage(
          "Too many requests. Please wait before requesting another email.",
        );
      } else if (error.code === "auth/network-request-failed") {
        setErrorMessage(
          "Network error. Please check your internet connection.",
        );
      } else {
        setErrorMessage(error.message || "Unable to send verification email.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Login to AgroNova</Text>

      <Text style={styles.subtitle}>
        Welcome back! Please login to continue.
      </Text>

      {errorMessage !== "" && (
        <Text style={styles.errorMessage}>{errorMessage}</Text>
      )}

      <TextInput
        style={styles.input}
        placeholder="Email"
        placeholderTextColor="#777777"
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setVerificationPending(false);
        }}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!loading}
      />

      <View style={styles.passwordContainer}>
        <TextInput
          style={styles.passwordInput}
          placeholder="Password"
          placeholderTextColor="#777777"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setVerificationPending(false);
          }}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          editable={!loading}
        />

        <TouchableOpacity
          style={styles.showButton}
          onPress={() => setShowPassword(!showPassword)}
          disabled={loading}
        >
          <Text style={styles.showButtonText}>
            {showPassword ? "Hide" : "Show"}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.button, loading && styles.disabledButton]}
        onPress={handleLogin}
        disabled={loading}
      >
        <Text style={styles.buttonText}>
          {loading ? "Checking Account..." : "Login"}
        </Text>
      </TouchableOpacity>

      {verificationPending && (
        <TouchableOpacity
          style={[styles.resendButton, loading && styles.disabledButton]}
          onPress={handleResendVerification}
          disabled={loading}
        >
          <Text style={styles.resendButtonText}>
            {loading ? "Sending..." : "Resend Verification Email"}
          </Text>
        </TouchableOpacity>
      )}

      <View style={styles.registerRow}>
        <Text style={styles.registerText}>Don't have an account?</Text>

        <TouchableOpacity
          onPress={() => router.push("/register")}
          disabled={loading}
        >
          <Text style={styles.registerLink}> Create Account</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
    justifyContent: "center",
    padding: 24,
  },

  title: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#111111",
    marginBottom: 8,
    textAlign: "center",
  },

  subtitle: {
    fontSize: 15,
    color: "#666666",
    textAlign: "center",
    marginBottom: 24,
  },

  errorMessage: {
    color: "#d32f2f",
    textAlign: "center",
    marginBottom: 15,
    fontSize: 14,
    fontWeight: "600",
  },

  input: {
    backgroundColor: "#ffffff",
    color: "#111111",
    borderWidth: 1,
    borderColor: "#cccccc",
    borderRadius: 8,
    padding: 12,
    marginBottom: 15,
    fontSize: 16,
  },

  passwordContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#cccccc",
    borderRadius: 8,
    marginBottom: 20,
    backgroundColor: "#ffffff",
  },

  passwordInput: {
    flex: 1,
    color: "#111111",
    padding: 12,
    fontSize: 16,
  },

  showButton: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },

  showButtonText: {
    color: "#2e7d32",
    fontWeight: "bold",
  },

  button: {
    backgroundColor: "#2e7d32",
    padding: 15,
    borderRadius: 8,
    alignItems: "center",
  },

  disabledButton: {
    opacity: 0.6,
  },

  buttonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
  },

  resendButton: {
    marginTop: 12,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#2e7d32",
    alignItems: "center",
  },

  resendButtonText: {
    color: "#2e7d32",
    fontSize: 14,
    fontWeight: "bold",
  },

  registerRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 20,
  },

  registerText: {
    color: "#666666",
    fontSize: 15,
  },

  registerLink: {
    color: "#2e7d32",
    fontSize: 15,
    fontWeight: "bold",
  },
});
