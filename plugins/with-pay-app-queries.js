// GM-10: botón "pagar" de los fijos. Para poder abrir (y saber si está instalada) cada app de pago:
// - Android 11+ pide declarar sus paquetes en <queries>
// - iOS solo deja preguntar canOpenURL por los URL schemes listados en LSApplicationQueriesSchemes
const { withAndroidManifest, withInfoPlist } = require('@expo/config-plugins');
const apps = require('../src/features/fixed/payApps.json');

const withAndroidQueries = (config) =>
  withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const queries = (manifest.queries ??= [{}]);
    const q = queries[0];
    q.package ??= [];
    for (const { pkg } of apps) {
      if (pkg && !q.package.some((p) => p.$['android:name'] === pkg)) q.package.push({ $: { 'android:name': pkg } });
    }
    return cfg;
  });

const withIosQueries = (config) =>
  withInfoPlist(config, (cfg) => {
    const list = new Set(cfg.modResults.LSApplicationQueriesSchemes ?? []);
    for (const a of apps) for (const s of a.ios ?? []) list.add(s);
    cfg.modResults.LSApplicationQueriesSchemes = [...list];
    return cfg;
  });

module.exports = function withPayAppQueries(config) {
  return withIosQueries(withAndroidQueries(config));
};
