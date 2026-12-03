import { API_BASE_URL } from "../config/api";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/firebase";

export default function GraphQLTestScreen() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthChecked(true);
    });

    return unsubscribe;
  }, []);

  const testGraphQL = async () => {
    if (!user) {
      setResult("Please login first.");
      return;
    }

    setLoading(true);
    setResult("");

    try {
      const token = await user.getIdToken();

      const response = await fetch(`${API_BASE_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: `
            query {
              serverInfo {
                name
                status
              }

              me {
                uid
                email
                emailVerified
              }

              myProblems(limit: 10) {
                id
                title
                category
                cropName
                createdAt
              }
            }
          `,
        }),
      });

      const data = await response.json();

      setResult(JSON.stringify(data, null, 2));
    } catch (error: any) {
      setResult("ERROR: " + (error.message || "Something went wrong"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>AgroNova GraphQL Test</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Firebase Authentication</Text>

        {!authChecked ? (
          <ActivityIndicator />
        ) : user ? (
          <>
            <Text style={styles.success}>Logged in successfully</Text>
            <Text style={styles.info}>Email: {user.email}</Text>
          </>
        ) : (
          <Text style={styles.error}>No logged-in user found.</Text>
        )}
      </View>

      <Pressable
        style={[styles.button, (!user || loading) && styles.disabled]}
        onPress={testGraphQL}
        disabled={!user || loading}
      >
        <Text style={styles.buttonText}>
          {loading ? "Testing..." : "Run GraphQL Test"}
        </Text>
      </Pressable>

      {loading && <ActivityIndicator style={styles.loader} />}

      {result !== "" && (
        <View style={styles.card}>
          <Text style={styles.label}>GraphQL Response</Text>
          <Text selectable style={styles.result}>
            {result}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 20,
    backgroundColor: "#f4f7f4",
  },
  heading: {
    fontSize: 24,
    fontWeight: "bold",
    marginBottom: 20,
    color: "#176b38",
  },
  card: {
    backgroundColor: "#ffffff",
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  label: {
    fontSize: 17,
    fontWeight: "bold",
    marginBottom: 10,
  },
  success: {
    color: "green",
    fontWeight: "bold",
    marginBottom: 6,
  },
  error: {
    color: "red",
    fontWeight: "bold",
  },
  info: {
    color: "#333333",
  },
  button: {
    backgroundColor: "#168344",
    padding: 15,
    borderRadius: 10,
    alignItems: "center",
  },
  disabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
  },
  loader: {
    margin: 20,
  },
  result: {
    fontSize: 12,
    lineHeight: 19,
    color: "#222222",
  },
});
