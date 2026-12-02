// expo-sqlite en web carga su motor como .wasm, así que Metro tiene que servir esos archivos.
// Los encabezados COOP/COEP que habilitan SharedArrayBuffer los agrega public/coi-sw.js.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('wasm');

module.exports = config;
