// Which version of the app is running: the app's own version, as people know it, and (once an over-the-air update is
// running) which update, since the version is the same for every update to a build.
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * The build's number (e.g. "23"), from expo-application. Read without importing it, since builds before 2.6.0 don't
 * have it (an update reaching them would crash on the import): those show no number.
 */
function buildNumber(): string | null {
  const app = requireOptionalNativeModule<{ nativeBuildVersion?: string | null }>('ExpoApplication');
  return app?.nativeBuildVersion || null;
}

/**
 * The running version, as the About screen shows it: "Version 2.6.0 (23)" (the build number where the build can say
 * it), and under it the update's short id (e.g. "Update 4afdef") once an over-the-air update is running; nothing there
 * for the code the build shipped with. (The id's last characters: its first ones are the time it was made, so updates
 * days apart all began the same.)
 */
export function versionLines(): { version: string; update: string | null } {
  const build = buildNumber();
  const version = `Version ${Constants.expoConfig?.version ?? '?'}${build ? ` (${build})` : ''}`;
  if (__DEV__) return { version, update: 'Development' };
  if (Updates.isEmbeddedLaunch || !Updates.updateId) return { version, update: null };
  return { version, update: `Update ${Updates.updateId.replace(/-/g, '').slice(-6)}` };
}
