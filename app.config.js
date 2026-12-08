// The app's as app.json has it, unless it's built as Shufflevale Online (APP_VARIANT=online): the online play test
// app, which installs beside Shufflevale as an app of its own. Its updates go to their own channel, for their own
// runtime version, so neither app can ever get the other's.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'online') return config;
  const { UTExportedTypeDeclarations, CFBundleDocumentTypes, ...infoPlist } = config.ios.infoPlist;
  return {
    ...config,
    name: 'Shufflevale Online',
    scheme: 'shufflevale-online',
    version: '0.2.0',
    runtimeVersion: 'online-2',
    // Being told it's your turn (see src/lib/online/notify.ts).
    plugins: [...config.plugins, 'expo-notifications'],
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.3rianmurray.shufflevale.online',
      infoPlist: {
        ...infoPlist,
        // Shufflevale files are Shufflevale's; this app can open them too.
        UTImportedTypeDeclarations: UTExportedTypeDeclarations,
        CFBundleDocumentTypes: CFBundleDocumentTypes.map((t) => ({ ...t, LSHandlerRank: 'Alternate' })),
      },
    },
    extra: { ...config.extra, online: true },
  };
};
