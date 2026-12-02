import { useRef, useState } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";

import { router } from "expo-router";

import {
  createUserWithEmailAndPassword,
  linkWithPhoneNumber,
  RecaptchaVerifier,
  sendEmailVerification,
  signOut,
  type ConfirmationResult,
} from "firebase/auth";

import { doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";

import { auth, db } from "@/firebase";

export default function RegisterScreen() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [role, setRole] = useState<"farmer" | "agriculturist">("farmer");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [accountCreated, setAccountCreated] = useState(false);

  const [verificationCode, setVerificationCode] = useState("");
  const [confirmationResult, setConfirmationResult] =
    useState<ConfirmationResult | null>(null);

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"error" | "success" | "">("");

  const recaptchaVerifier = useRef<RecaptchaVerifier | null>(null);

  const showMessage = (text: string, type: "error" | "success") => {
    setMessage(text);
    setMessageType(type);
  };

  // Convert Bangladeshi phone numbers into Firebase E.164 format.
  const normalizePhoneNumber = (value: string): string | null => {
    const cleaned = value.replace(/[\s()-]/g, "");

    if (/^01[3-9]\d{8}$/.test(cleaned)) {
      return "+880" + cleaned.slice(1);
    }

    if (/^8801[3-9]\d{8}$/.test(cleaned)) {
      return "+" + cleaned;
    }

    if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
      return cleaned;
    }

    return null;
  };

  const clearRecaptchaVerifier = () => {
    if (recaptchaVerifier.current) {
      recaptchaVerifier.current.clear();
      recaptchaVerifier.current = null;
    }
  };

  // Create a fresh reCAPTCHA verifier before sending an OTP.
  const createRecaptchaVerifier = (): RecaptchaVerifier => {
    if (Platform.OS !== "web") {
      throw new Error(
        "Phone verification is currently configured for the web browser only.",
      );
    }

    clearRecaptchaVerifier();

    const verifier = new RecaptchaVerifier(auth, "recaptcha-container", {
      size: "normal",
    });

    recaptchaVerifier.current = verifier;

    return verifier;
  };

  // Send an OTP and link the phone number to the current email account.
  const sendPhoneVerificationCode = async () => {
    const normalizedPhone = normalizePhoneNumber(phone);

    if (!normalizedPhone) {
      throw new Error("Enter a valid phone number, e.g. 017XXXXXXXX.");
    }

    const currentUser = auth.currentUser;

    if (!currentUser) {
      throw new Error(
        "Your account session was not found. Please login again.",
      );
    }

    const verifier = createRecaptchaVerifier();

    const result = await linkWithPhoneNumber(
      currentUser,
      normalizedPhone,
      verifier,
    );

    setPhone(normalizedPhone);
    setConfirmationResult(result);
    setVerificationCode("");

    showMessage(`Verification code sent to ${normalizedPhone}.`, "success");
  };

  // Reset the registration form after the account has been created.
  const resetRegistrationForm = () => {
    setAccountCreated(false);
    setConfirmationResult(null);
    setVerificationCode("");

    setName("");
    setEmail("");
    setPhone("");
    setPassword("");
    setConfirmPassword("");
    setRole("farmer");
    setShowPassword(false);
    setShowConfirmPassword(false);

    clearRecaptchaVerifier();
  };

  // Finish registration without requiring phone verification.
  const handleSkipPhoneVerification = async () => {
    setMessage("");
    setMessageType("");

    try {
      setLoading(true);

      const currentUser = auth.currentUser;

      if (!currentUser) {
        throw new Error(
          "Your account session was not found. Please login again.",
        );
      }

      // Account and profile were already created by handleRegister.
      // Phone verification is optional, so do not block registration here.
      await signOut(auth);

      showMessage(
        "Account created. Please verify your email, then login. Phone verification can be completed later.",
        "success",
      );

      resetRegistrationForm();
    } catch (error: any) {
      console.log("SKIP PHONE VERIFICATION ERROR:", error);

      showMessage(
        error.message || "Could not finish registration. Please try again.",
        "error",
      );
    } finally {
      setLoading(false);
    }
  };

  // Create an email/password account and send the email verification link.
  const handleRegister = async () => {
    setMessage("");
    setMessageType("");

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim() ? normalizePhoneNumber(phone) : null;

    if (!cleanName || !cleanEmail || !password || !confirmPassword) {
      showMessage("Please fill in all required fields.", "error");
      return;
    }

    if (cleanName.length < 2) {
      showMessage("Please enter a valid name.", "error");
      return;
    }

    if (!cleanEmail.includes("@")) {
      showMessage("Please enter a valid email address.", "error");
      return;
    }

    if (phone.trim() && !normalizedPhone) {
      showMessage("Enter a valid phone number, e.g. 017XXXXXXXX.", "error");
      return;
    }

    if (password.length < 6) {
      showMessage("Password must be at least 6 characters.", "error");
      return;
    }

    if (password !== confirmPassword) {
      showMessage("Passwords do not match.", "error");
      return;
    }

    try {
      setLoading(true);

      const userCredential = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password,
      );

      const user = userCredential.user;

      // Save the profile before asking for any optional phone verification.
      await setDoc(doc(db, "users", user.uid), {
        name: cleanName,
        email: user.email,
        phoneNumber: normalizedPhone,
        phoneVerified: false,
        role: role,
        createdAt: serverTimestamp(),
      });

      // Email verification remains required for login.
      await sendEmailVerification(user);

      setAccountCreated(true);

      if (!normalizedPhone) {
        showMessage(
          "Account created and verification email sent. Phone verification is optional; you can finish registration below.",
          "success",
        );
      } else {
        showMessage(
          "Account created and verification email sent. You may verify your phone now or skip it.",
          "success",
        );

        // Keep the previous OTP flow, but it is no longer mandatory.
        try {
          await sendPhoneVerificationCode();
        } catch (otpError: any) {
          console.log("OPTIONAL PHONE OTP ERROR:", otpError);

          showMessage(
            `Account created and verification email sent. Phone OTP could not be sent: ${
              otpError.message || "Please try again or skip phone verification."
            }`,
            "error",
          );
        }
      }
    } catch (error: any) {
      console.log("REGISTRATION ERROR:", error);

      if (error.code === "auth/email-already-in-use") {
        showMessage(
          "This email is already registered. Please login instead.",
          "error",
        );
      } else if (error.code === "auth/invalid-email") {
        showMessage("Please enter a valid email address.", "error");
      } else if (error.code === "auth/weak-password") {
        showMessage(
          "Password is too weak. Use at least 6 characters.",
          "error",
        );
      } else if (error.code === "permission-denied") {
        showMessage(
          "Permission denied. Please check Firestore Rules.",
          "error",
        );
      } else if (error.code === "auth/network-request-failed") {
        showMessage(
          "Network error. Please check your internet connection.",
          "error",
        );
      } else {
        showMessage(
          error.message || "Something went wrong. Please try again.",
          "error",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // Retry sending OTP if the account was created but SMS sending failed.
  const handleResendCode = async () => {
    setMessage("");
    setMessageType("");

    try {
      setLoading(true);
      await sendPhoneVerificationCode();
    } catch (error: any) {
      console.log("RESEND OTP ERROR:", error);

      showMessage(
        error.message || "Could not resend the verification code.",
        "error",
      );
    } finally {
      setLoading(false);
    }
  };

  // Verify the OTP and update the user's Firestore profile.
  const handleVerifyPhone = async () => {
    setMessage("");
    setMessageType("");

    if (!confirmationResult) {
      showMessage("Please request a verification code first.", "error");
      return;
    }

    const code = verificationCode.trim();

    if (!/^\d{6}$/.test(code)) {
      showMessage("Enter the 6-digit verification code.", "error");
      return;
    }

    try {
      setLoading(true);

      const userCredential = await confirmationResult.confirm(code);
      const verifiedPhone = userCredential.user.phoneNumber;

      await updateDoc(doc(db, "users", userCredential.user.uid), {
        phoneNumber: verifiedPhone || normalizePhoneNumber(phone),
        phoneVerified: true,
        phoneVerifiedAt: serverTimestamp(),
      });

      await signOut(auth);

      showMessage(
        "Phone number verified successfully! Please verify your email, then login.",
        "success",
      );

      resetRegistrationForm();
    } catch (error: any) {
      console.log("PHONE VERIFICATION ERROR:", error);

      if (error.code === "auth/invalid-verification-code") {
        showMessage("Incorrect verification code. Please try again.", "error");
      } else if (
        error.code === "auth/code-expired" ||
        error.code === "auth/session-expired"
      ) {
        showMessage(
          "Verification code expired. Please request a new code.",
          "error",
        );

        setConfirmationResult(null);
      } else if (error.code === "permission-denied") {
        showMessage(
          "Firestore permission denied while saving verification status.",
          "error",
        );
      } else {
        showMessage(error.message || "Phone verification failed.", "error");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Create Account</Text>

      <Text style={styles.subtitle}>
        Join AgroNova and connect with the agricultural community.
      </Text>

      {message !== "" && (
        <Text
          style={[
            styles.message,
            messageType === "error"
              ? styles.errorMessage
              : styles.successMessage,
          ]}
        >
          {message}
        </Text>
      )}

      {!accountCreated ? (
        <>
          <TextInput
            style={styles.input}
            placeholder="Full Name"
            placeholderTextColor="#777777"
            value={name}
            onChangeText={setName}
            editable={!loading}
          />

          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#777777"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!loading}
          />

          <TextInput
            style={styles.input}
            placeholder="Phone Number (Optional)"
            placeholderTextColor="#777777"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            editable={!loading}
          />

          <View style={styles.passwordContainer}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Password"
              placeholderTextColor="#777777"
              value={password}
              onChangeText={setPassword}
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

          <View style={styles.passwordContainer}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Confirm Password"
              placeholderTextColor="#777777"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry={!showConfirmPassword}
              autoCapitalize="none"
              editable={!loading}
            />

            <TouchableOpacity
              style={styles.showButton}
              onPress={() => setShowConfirmPassword(!showConfirmPassword)}
              disabled={loading}
            >
              <Text style={styles.showButtonText}>
                {showConfirmPassword ? "Hide" : "Show"}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.roleTitle}>I am a:</Text>

          <View style={styles.roleContainer}>
            <TouchableOpacity
              style={[
                styles.roleButton,
                role === "farmer" && styles.selectedRole,
              ]}
              onPress={() => setRole("farmer")}
              disabled={loading}
            >
              <Text
                style={[
                  styles.roleText,
                  role === "farmer" && styles.selectedRoleText,
                ]}
              >
                Farmer
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.roleButton,
                role === "agriculturist" && styles.selectedRole,
              ]}
              onPress={() => setRole("agriculturist")}
              disabled={loading}
            >
              <Text
                style={[
                  styles.roleText,
                  role === "agriculturist" && styles.selectedRoleText,
                ]}
              >
                Agriculturist
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.button, loading && styles.disabledButton]}
            onPress={handleRegister}
            disabled={loading}
          >
            <Text style={styles.buttonText}>
              {loading ? "Creating Account..." : "Create Account"}
            </Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.verificationTitle}>
            Verify Your Phone Number (Optional)
          </Text>

          <Text style={styles.verificationSubtitle}>
            {phone.trim()
              ? `Enter the 6-digit code sent to ${phone}.`
              : "You can skip phone verification and continue with email verification."}
          </Text>

          {confirmationResult ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="6-digit OTP"
                placeholderTextColor="#777777"
                value={verificationCode}
                onChangeText={(value) =>
                  setVerificationCode(value.replace(/\D/g, "").slice(0, 6))
                }
                keyboardType="number-pad"
                maxLength={6}
                editable={!loading}
              />

              <TouchableOpacity
                style={[styles.button, loading && styles.disabledButton]}
                onPress={handleVerifyPhone}
                disabled={loading}
              >
                <Text style={styles.buttonText}>
                  {loading ? "Verifying..." : "Verify Phone"}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}

          {phone.trim() !== "" && (
            <TouchableOpacity
              style={[styles.resendButton, loading && styles.disabledButton]}
              onPress={handleResendCode}
              disabled={loading}
            >
              <Text style={styles.resendButtonText}>
                {loading
                  ? "Please wait..."
                  : confirmationResult
                    ? "Resend Verification Code"
                    : "Send Verification Code"}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.skipButton, loading && styles.disabledButton]}
            onPress={handleSkipPhoneVerification}
            disabled={loading}
          >
            <Text style={styles.skipButtonText}>
              {loading ? "Please wait..." : "Skip Phone Verification"}
            </Text>
          </TouchableOpacity>
        </>
      )}

      {/* Firebase reCAPTCHA container for web */}
      {Platform.OS === "web" && (
        <View
          nativeID="recaptcha-container"
          style={styles.recaptchaContainer}
        />
      )}

      {!accountCreated && (
        <View style={styles.loginRow}>
          <Text style={styles.loginText}>Already have an account?</Text>

          <TouchableOpacity
            onPress={() => router.push("/login")}
            disabled={loading}
          >
            <Text style={styles.loginLink}> Login</Text>
          </TouchableOpacity>
        </View>
      )}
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
    marginBottom: 22,
  },

  message: {
    textAlign: "center",
    marginBottom: 15,
    fontSize: 14,
    fontWeight: "600",
  },

  errorMessage: {
    color: "#d32f2f",
  },

  successMessage: {
    color: "#2e7d32",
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
    marginBottom: 15,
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

  roleTitle: {
    color: "#111111",
    fontSize: 16,
    fontWeight: "600",
    marginTop: 2,
    marginBottom: 10,
  },

  roleContainer: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 20,
  },

  roleButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cccccc",
    borderRadius: 8,
    padding: 12,
    alignItems: "center",
  },

  selectedRole: {
    backgroundColor: "#2e7d32",
    borderColor: "#2e7d32",
  },

  roleText: {
    color: "#111111",
    fontSize: 16,
  },

  selectedRoleText: {
    color: "#ffffff",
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

  verificationTitle: {
    color: "#111111",
    fontSize: 21,
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: 8,
  },

  verificationSubtitle: {
    color: "#666666",
    fontSize: 14,
    textAlign: "center",
    marginBottom: 20,
  },

  resendButton: {
    padding: 13,
    alignItems: "center",
    marginTop: 10,
  },

  resendButtonText: {
    color: "#2e7d32",
    fontSize: 15,
    fontWeight: "bold",
  },

  skipButton: {
    padding: 13,
    alignItems: "center",
    marginTop: 10,
    borderWidth: 1,
    borderColor: "#2e7d32",
    borderRadius: 8,
  },

  skipButtonText: {
    color: "#2e7d32",
    fontSize: 15,
    fontWeight: "bold",
  },

  recaptchaContainer: {
    alignItems: "center",
    marginTop: 12,
    marginBottom: 12,
  },

  loginRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 20,
  },

  loginText: {
    color: "#666666",
    fontSize: 15,
  },

  loginLink: {
    color: "#2e7d32",
    fontSize: 15,
    fontWeight: "bold",
  },
});
