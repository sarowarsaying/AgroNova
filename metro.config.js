const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

// TensorFlow Lite model support
config.resolver.assetExts.push("tflite");

// Preserve NativeWind configuration
module.exports = withNativeWind(config, {
  input: "./global.css",
});
