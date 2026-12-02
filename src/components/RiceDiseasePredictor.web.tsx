import { StyleSheet, Text, View } from "react-native";

type Props = {
  imageUri: string;
  onPredictionChange?: (prediction: null) => void;
};

export default function RiceDiseasePredictor({ imageUri }: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.heading}>🌾 Offline Rice Disease Detection</Text>

      <Text style={styles.message}>
        Offline TensorFlow Lite prediction is available in the Android
        development build. Browser prediction is not supported.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 14,
    borderWidth: 1,
    borderColor: "#B7DDB8",
    borderRadius: 12,
    backgroundColor: "#F7FFF7",
    gap: 8,
  },
  heading: {
    fontSize: 17,
    fontWeight: "700",
    color: "#225C2A",
  },
  message: {
    fontSize: 13,
    lineHeight: 20,
    color: "#555555",
  },
});
