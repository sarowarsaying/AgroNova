import { router } from "expo-router";
import { onAuthStateChanged } from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import YouTubePlayer from "@/components/youtube-player";
import { auth, db } from "@/firebase";

type VideoItem = {
  id: string;
  title: string;
  videoId: string;
  videoUrl: string;
  createdBy: string;
  createdByRole: string;
  createdAt: any;
};

function extractYouTubeVideoId(value: string): string | null {
  const input = value.trim();

  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  try {
    const url = new URL(input);
    const hostname = url.hostname.replace(/^www\./, "").toLowerCase();

    if (hostname === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (
      hostname === "youtube.com" ||
      hostname === "m.youtube.com" ||
      hostname === "youtube-nocookie.com"
    ) {
      const fromQuery = url.searchParams.get("v");

      if (fromQuery && /^[a-zA-Z0-9_-]{11}$/.test(fromQuery)) {
        return fromQuery;
      }

      const parts = url.pathname.split("/").filter(Boolean);
      const markerIndex = parts.findIndex((part) =>
        ["embed", "shorts", "live"].includes(part),
      );

      const id = markerIndex >= 0 ? parts[markerIndex + 1] : null;

      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }

  return null;
}

export default function ExploreScreen() {
  const [role, setRole] = useState("");
  const [userId, setUserId] = useState("");

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");

  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [videoError, setVideoError] = useState("");

  const canPublish = role === "admin" || role === "agriculturist";

  // Get authenticated user and their role
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setUserId("");
        setRole("");
        return;
      }

      setUserId(user.uid);

      try {
        const userSnapshot = await getDoc(doc(db, "users", user.uid));

        if (userSnapshot.exists()) {
          const userRole = String(userSnapshot.data().role || "").toLowerCase();

          setRole(userRole);
        } else {
          setRole("");
        }
      } catch (error) {
        console.error("USER ROLE ERROR:", error);
        setRole("");
      }
    });

    return unsubscribe;
  }, []);

  // Listen to published videos in real time
  useEffect(() => {
    const videosQuery = query(
      collection(db, "videos"),
      where("status", "==", "published"),
    );

    const unsubscribe = onSnapshot(
      videosQuery,
      (snapshot) => {
        const videoList: VideoItem[] = snapshot.docs.map((item) => ({
          id: item.id,
          ...(item.data() as Omit<VideoItem, "id">),
        }));

        videoList.sort((a, b) => {
          const timeA = a.createdAt?.toMillis?.() || 0;
          const timeB = b.createdAt?.toMillis?.() || 0;
          return timeB - timeA;
        });

        setVideos(videoList);
        setLoading(false);
      },
      (error) => {
        console.error("VIDEO LIST ERROR:", error);
        setVideoError("Unable to load videos. Please check your connection.");
        setLoading(false);
      },
    );

    return unsubscribe;
  }, []);

  // Publish a video
  const handlePublishVideo = async () => {
    const cleanTitle = title.trim();
    const cleanUrl = videoUrl.trim();
    const videoId = extractYouTubeVideoId(cleanUrl);

    if (!canPublish) {
      Alert.alert("Access denied", "You cannot publish videos.");
      return;
    }

    if (!cleanTitle) {
      Alert.alert("Missing title", "Please enter a video title.");
      return;
    }

    if (cleanTitle.length > 120) {
      Alert.alert("Invalid title", "Title must be within 120 characters.");
      return;
    }

    if (!videoId) {
      Alert.alert("Invalid link", "Please enter a valid YouTube link.");
      return;
    }

    if (!userId) {
      Alert.alert("Authentication required", "Please log in again.");
      return;
    }

    try {
      setPublishing(true);

      await addDoc(collection(db, "videos"), {
        title: cleanTitle,
        videoId,
        videoUrl: cleanUrl,
        createdBy: userId,
        createdByRole: role,
        status: "published",
        createdAt: serverTimestamp(),
      });

      setTitle("");
      setVideoUrl("");

      Alert.alert("Success", "Video published successfully!");
    } catch (error) {
      console.error("VIDEO PUBLISH ERROR:", error);
      Alert.alert(
        "Publish failed",
        "Unable to publish the video. Please check your permissions.",
      );
    } finally {
      setPublishing(false);
    }
  };

  // Delete video
  const handleDeleteVideo = (video: VideoItem) => {
    const canDelete =
      role === "admin" ||
      (role === "agriculturist" && video.createdBy === userId);

    if (!canDelete) {
      Alert.alert("Access denied", "You cannot delete this video.");
      return;
    }

    Alert.alert(
      "Delete video",
      `Are you sure you want to delete "${video.title}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDoc(doc(db, "videos", video.id));

              if (activeVideoId === video.videoId) {
                setActiveVideoId(null);
              }

              Alert.alert("Deleted", "Video deleted successfully.");
            } catch (error) {
              console.error("VIDEO DELETE ERROR:", error);
              Alert.alert("Error", "Unable to delete this video.");
            }
          },
        },
      ],
    );
  };

  return (
    <ThemedView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ThemedText type="title">Explore</ThemedText>

        <ThemedText style={styles.description}>
          Explore agricultural information, crop problems, resources, and nearby
          agricultural services.
        </ThemedText>

        <Pressable
          onPress={() => router.push("/ai-assistant")}
          style={styles.aiCard}
        >
          <ThemedText type="subtitle">🤖 AI Agricultural Assistant</ThemedText>

          <ThemedText>
            Ask questions about crop problems, diseases, cultivation, soil, and
            other agricultural topics.
          </ThemedText>

          <ThemedText style={styles.openText}>Open AI Assistant →</ThemedText>
        </Pressable>

        {/* ADMIN AND AGRICULTURIST VIDEO PUBLISHING */}
        {canPublish && (
          <View style={styles.videoSection}>
            <ThemedText type="subtitle">
              🎬 Publish Agricultural Video
            </ThemedText>

            <ThemedText style={styles.videoDescription}>
              Add an educational YouTube video to the AgroNova video library.
            </ThemedText>

            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Enter video title"
              placeholderTextColor="#777777"
              style={styles.input}
              maxLength={120}
            />

            <TextInput
              value={videoUrl}
              onChangeText={setVideoUrl}
              placeholder="Paste YouTube video link"
              placeholderTextColor="#777777"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.input}
            />

            <Pressable
              style={[
                styles.publishButton,
                publishing && styles.disabledButton,
              ]}
              onPress={handlePublishVideo}
              disabled={publishing}
            >
              {publishing ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.buttonText}>Publish Video</Text>
              )}
            </Pressable>
          </View>
        )}

        {/* PUBLIC VIDEO LIBRARY */}
        <View style={styles.librarySection}>
          <ThemedText type="subtitle">
            📚 Agricultural Learning Videos
          </ThemedText>

          <ThemedText style={styles.videoDescription}>
            Watch educational videos about crop cultivation, pest control, and
            disease management.
          </ThemedText>

          {loading ? (
            <ActivityIndicator size="large" color="#2e7d32" />
          ) : videos.length === 0 ? (
            <View style={styles.videoPlaceholder}>
              <Text style={styles.placeholderIcon}>▶</Text>
              <Text style={styles.placeholderText}>
                No educational videos have been published yet.
              </Text>
            </View>
          ) : (
            videos.map((video) => {
              const canDelete =
                role === "admin" ||
                (role === "agriculturist" && video.createdBy === userId);

              return (
                <View key={video.id} style={styles.videoCard}>
                  <Text style={styles.videoTitle}>{video.title}</Text>

                  <Pressable
                    style={styles.playButton}
                    onPress={() =>
                      setActiveVideoId(
                        activeVideoId === video.videoId ? null : video.videoId,
                      )
                    }
                  >
                    <Text style={styles.playButtonText}>
                      {activeVideoId === video.videoId
                        ? "Close Video ▲"
                        : "▶ Watch Video"}
                    </Text>
                  </Pressable>

                  {activeVideoId === video.videoId && (
                    <View style={styles.playerArea}>
                      <YouTubePlayer videoId={video.videoId} />

                      <Text style={styles.playerNote}>
                        Playback depends on YouTube availability and embedding
                        permissions.
                      </Text>
                    </View>
                  )}

                  {canDelete && (
                    <Pressable
                      onPress={() => handleDeleteVideo(video)}
                      style={styles.deleteButton}
                    >
                      <Text style={styles.deleteButtonText}>Delete Video</Text>
                    </Pressable>
                  )}
                </View>
              );
            })
          )}

          {!!videoError && <Text style={styles.errorText}>{videoError}</Text>}
        </View>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">🌾 Crop Information</ThemedText>
          <ThemedText>
            Learn about different crops and their basic information.
          </ThemedText>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">🦠 Crop Problems</ThemedText>
          <ThemedText>
            Explore common crop diseases and agricultural problems.
          </ThemedText>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">📚 Agricultural Resources</ThemedText>
          <ThemedText>
            Find useful agricultural learning materials and resources.
          </ThemedText>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">📍 Nearby Services</ThemedText>
          <ThemedText>
            Find nearby agricultural service centers and support.
          </ThemedText>
        </ThemedView>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  container: {
    padding: 24,
    paddingBottom: 36,
    gap: 16,
  },
  description: {
    marginBottom: 8,
  },
  aiCard: {
    padding: 18,
    borderRadius: 12,
    gap: 8,
    backgroundColor: "#e8f5e9",
  },
  openText: {
    marginTop: 4,
    fontWeight: "700",
    color: "#1b5e20",
  },
  videoSection: {
    padding: 18,
    borderRadius: 14,
    gap: 12,
    backgroundColor: "#f1f8e9",
  },
  librarySection: {
    padding: 18,
    borderRadius: 14,
    gap: 14,
    backgroundColor: "#f1f8e9",
  },
  videoDescription: {
    color: "#455a45",
    lineHeight: 20,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: "#a5bda0",
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#ffffff",
    color: "#222222",
    fontSize: 15,
  },
  publishButton: {
    minHeight: 46,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2e7d32",
  },
  disabledButton: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 15,
  },
  videoCard: {
    padding: 14,
    borderRadius: 12,
    gap: 12,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#d8e5d4",
  },
  videoTitle: {
    color: "#263626",
    fontSize: 16,
    fontWeight: "700",
  },
  playButton: {
    minHeight: 42,
    borderRadius: 8,
    backgroundColor: "#2e7d32",
    alignItems: "center",
    justifyContent: "center",
  },
  playButtonText: {
    color: "#ffffff",
    fontWeight: "700",
  },
  playerArea: {
    gap: 8,
  },
  playerNote: {
    color: "#526052",
    fontSize: 12,
    lineHeight: 17,
  },
  deleteButton: {
    alignSelf: "flex-start",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 7,
    backgroundColor: "#ffebee",
  },
  deleteButtonText: {
    color: "#b71c1c",
    fontWeight: "700",
  },
  videoPlaceholder: {
    minHeight: 130,
    borderRadius: 12,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#dce8d8",
  },
  placeholderIcon: {
    color: "#2e7d32",
    fontSize: 34,
    fontWeight: "700",
  },
  placeholderText: {
    color: "#455a45",
    textAlign: "center",
    lineHeight: 20,
  },
  errorText: {
    color: "#b00020",
    fontSize: 13,
  },
  card: {
    padding: 18,
    borderRadius: 12,
    gap: 8,
  },
});
