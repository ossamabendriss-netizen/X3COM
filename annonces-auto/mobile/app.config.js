// ESSAI=1 : version de test autonome, installée à côté de la vraie application.
module.exports = ({ config }) => process.env.ESSAI !== "1" ? config : {
  ...config,
  name: "Annonce Essai",
  android: { ...config.android, package: config.android.package + ".essai" },
  ios: { ...config.ios, bundleIdentifier: config.ios.bundleIdentifier + ".essai" },
  extra: { ...config.extra, essai: true, serveur: "https://essai.invalid" }
};
