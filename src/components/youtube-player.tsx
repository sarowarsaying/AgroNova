import { createElement } from "react";
import { StyleSheet, View } from "react-native";

type YouTubePlayerProps = {
  videoId: string;
};

export default function YouTubePlayer({ videoId }: YouTubePlayerProps) {
  const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1`;

  return (
    <View style={styles.container}>
      {createElement("iframe" as any, {
        title: "Agricultural learning video",
        src: embedUrl,
        allow:
          "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
        allowFullScreen: true,
        referrerPolicy: "strict-origin-when-cross-origin",
        style: {
          width: "100%",
          height: "100%",
          border: 0,
          display: "block",
          backgroundColor: "#000000",
        },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    height: 220,
    overflow: "hidden",
    borderRadius: 12,
    backgroundColor: "#000000",
  },
});
