// Adds the Google Maps key from the environment so it is never committed.
// Set GOOGLE_MAPS_API_KEY before running expo or eas build.
const key = process.env.GOOGLE_MAPS_API_KEY;

module.exports = ({ config }) => ({
  ...config,
  ios: { ...config.ios, config: { googleMapsApiKey: key } },
  android: { ...config.android, config: { googleMaps: { apiKey: key } } },
  web: { ...config.web, config: { googleMaps: { apiKey: key } } },
});
