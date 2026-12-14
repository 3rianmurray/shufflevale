// The test build (eas.json's `test` profile): a TestFlight copy that gets over-the-air updates from the `test` channel
// first, to be tried before the same update goes to everyone. App Store Connect won't take more builds of a version
// that's out, so it's numbered one up; but it runs the same updates as the version that's out (its runtime), so what's
// tried is exactly what everyone gets. (Only while its native code is the same as that version's.)
const TEST_VERSION = '2.5.1';
const RUNTIME = '2.5.0';

module.exports = ({ config }) => (process.env.SHUFFLEVALE_TEST === '1' ? { ...config, version: TEST_VERSION, runtimeVersion: RUNTIME } : config);
