import { useState } from "react";
import {
    ActivityIndicator,
    Image,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";

import { toByteArray } from "base64-js";
import * as ImageManipulator from "expo-image-manipulator";
import jpeg from "jpeg-js";
import { useTensorflowModel } from "react-native-fast-tflite";

import type { RiceDiseasePrediction } from "./rice-disease-types";

type Props = {
  imageUri: string;
  onPredictionChange?: (prediction: RiceDiseasePrediction | null) => void;
};

const MODEL_NAME = "chashibhai-rice-disease-cls";

const LABELS: Record<string, string> = {
  Rice__Bacterial_Leaf_Blight: "Bacterial Leaf Blight",
  Rice__Brown_Spot: "Brown Spot",
  Rice__Healthy_Leaf: "Healthy Leaf",
  Rice__Leaf_Blast: "Leaf Blast",
  Rice__Leaf_Scald: "Leaf Scald",
  Rice__Narrow_Brown_Leaf_Spot: "Narrow Brown Leaf Spot",
  Rice__Rice_Hispa: "Rice Hispa",
  Rice__Sheath_Blight: "Sheath Blight",
};

const EXPECTED_INPUT_SHAPE = [1, 640, 640, 3];

export default function RiceDiseasePredictor({
  imageUri,
  onPredictionChange,
}: Props) {
  const plugin = useTensorflowModel(
    require("../../assets/models/rice-leaf-disease/model.tflite"),
    [],
  );

  const [predicting, setPredicting] = useState(false);
  const [prediction, setPrediction] = useState<RiceDiseasePrediction | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState("");

  async function handlePrediction() {
    if (plugin.state !== "loaded" || !plugin.model) {
      return;
    }

    try {
      setPredicting(true);
      setErrorMessage("");
      setPrediction(null);
      onPredictionChange?.(null);

      const model = plugin.model;

      // Validate model input tensor.
      const inputTensor = model.inputs[0];

      if (
        !inputTensor ||
        JSON.stringify(inputTensor.shape) !==
          JSON.stringify(EXPECTED_INPUT_SHAPE)
      ) {
        throw new Error(
          "The model input shape does not match the expected 640x640 RGB format.",
        );
      }

      if (inputTensor.dataType !== "float32") {
        throw new Error(
          `Unsupported model input type: ${inputTensor.dataType}`,
        );
      }

      // Read the selected image dimensions.
      const dimensions = await new Promise<{
        width: number;
        height: number;
      }>((resolve, reject) => {
        Image.getSize(
          imageUri,
          (width, height) => resolve({ width, height }),
          reject,
        );
      });

      if (!dimensions.width || !dimensions.height) {
        throw new Error("Could not read the selected image dimensions.");
      }

      // Resize the shortest side to 640 while preserving aspect ratio.
      const scale = 640 / Math.min(dimensions.width, dimensions.height);

      const resizedWidth = Math.round(dimensions.width * scale);
      const resizedHeight = Math.round(dimensions.height * scale);

      // Center crop to 640x640.
      const cropX = Math.floor((resizedWidth - 640) / 2);
      const cropY = Math.floor((resizedHeight - 640) / 2);

      const preparedImage = await ImageManipulator.manipulateAsync(
        imageUri,
        [
          {
            resize: {
              width: resizedWidth,
              height: resizedHeight,
            },
          },
          {
            crop: {
              originX: cropX,
              originY: cropY,
              width: 640,
              height: 640,
            },
          },
        ],
        {
          compress: 1,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        },
      );

      if (!preparedImage.base64) {
        throw new Error("Could not prepare the image for prediction.");
      }

      // Decode JPEG into RGBA pixel data.
      const jpegBytes = toByteArray(preparedImage.base64);

      const decodedImage = jpeg.decode(jpegBytes, {
        useTArray: true,
        formatAsRGBA: true,
        maxMemoryUsageInMB: 128,
      });

      if (decodedImage.width !== 640 || decodedImage.height !== 640) {
        throw new Error("Image preprocessing did not produce 640x640.");
      }

      // Convert RGBA into normalized RGB Float32Array.
      // Model expects NHWC RGB values in the 0-1 range.
      const rgbInput = new Float32Array(640 * 640 * 3);

      let targetIndex = 0;

      for (
        let sourceIndex = 0;
        sourceIndex < decodedImage.data.length;
        sourceIndex += 4
      ) {
        rgbInput[targetIndex++] = decodedImage.data[sourceIndex] / 255;
        rgbInput[targetIndex++] = decodedImage.data[sourceIndex + 1] / 255;
        rgbInput[targetIndex++] = decodedImage.data[sourceIndex + 2] / 255;
      }

      // Run TensorFlow Lite inference on the device.
      const outputs = await model.run([rgbInput.buffer as ArrayBuffer]);

      if (!outputs.length) {
        throw new Error("The model returned no prediction output.");
      }

      const scores = new Float32Array(outputs[0]);

      if (scores.length !== 8) {
        throw new Error(
          `Expected 8 output classes, but received ${scores.length}.`,
        );
      }

      // Find the class with the highest probability.
      let bestIndex = 0;

      for (let i = 1; i < scores.length; i++) {
        if (scores[i] > scores[bestIndex]) {
          bestIndex = i;
        }
      }

      const className = Object.keys(LABELS)[bestIndex];
      const confidence = scores[bestIndex] * 100;

      if (!Number.isFinite(confidence) || confidence < 0 || confidence > 100) {
        throw new Error("The model returned an invalid confidence score.");
      }

      const result: RiceDiseasePrediction = {
        className,
        label: LABELS[className],
        confidence: Number(confidence.toFixed(1)),
        model: MODEL_NAME,
      };

      setPrediction(result);
      onPredictionChange?.(result);
    } catch (error) {
      console.error("RICE TFLITE PREDICTION ERROR:", error);

      setPrediction(null);
      onPredictionChange?.(null);

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not run rice disease prediction.",
      );
    } finally {
      setPredicting(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>🌾 Offline Rice Disease Detection</Text>

      {plugin.state === "loading" && (
        <View style={styles.statusRow}>
          <ActivityIndicator color="#2E7D32" />
          <Text style={styles.statusText}>Loading rice disease model...</Text>
        </View>
      )}

      {plugin.state === "error" && (
        <Text style={styles.error}>
          Model loading failed: {plugin.error.message}
        </Text>
      )}

      {plugin.state === "loaded" && (
        <>
          <Pressable
            style={[styles.button, predicting && styles.disabled]}
            onPress={handlePrediction}
            disabled={predicting}
          >
            {predicting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>Run Offline Prediction</Text>
            )}
          </Pressable>

          {predicting && (
            <Text style={styles.statusText}>
              Analyzing image on this device...
            </Text>
          )}
        </>
      )}

      {errorMessage !== "" && <Text style={styles.error}>{errorMessage}</Text>}

      {prediction && (
        <View style={styles.resultBox}>
          <Text style={styles.resultHeading}>Prediction Result</Text>

          <Text style={styles.resultLabel}>{prediction.label}</Text>

          <Text style={styles.confidence}>
            Confidence: {prediction.confidence}%
          </Text>

          <Text style={styles.disclaimer}>
            This is an AI prediction, not a confirmed diagnosis. Consult an
            agriculturist before taking treatment decisions.
          </Text>
        </View>
      )}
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
    gap: 12,
  },
  heading: {
    fontSize: 17,
    fontWeight: "700",
    color: "#225C2A",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  statusText: {
    color: "#555555",
    fontSize: 13,
  },
  button: {
    minHeight: 48,
    borderRadius: 9,
    backgroundColor: "#2E7D32",
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 15,
  },
  error: {
    color: "#C62828",
    fontSize: 13,
  },
  resultBox: {
    padding: 12,
    borderRadius: 9,
    backgroundColor: "#FFFFFF",
    gap: 8,
  },
  resultHeading: {
    fontWeight: "700",
    fontSize: 16,
    color: "#225C2A",
  },
  resultLabel: {
    fontWeight: "700",
    fontSize: 19,
    color: "#222222",
  },
  confidence: {
    fontSize: 15,
    fontWeight: "600",
    color: "#2E7D32",
  },
  disclaimer: {
    color: "#666666",
    fontSize: 12,
    lineHeight: 18,
  },
});
