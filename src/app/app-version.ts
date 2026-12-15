// The app's version, read from package.json: the only place it is written (spec 013).
// Bump it in package.json per the README's Versioning section.
import packageInfo from '../../package.json';

export const APP_VERSION: string = packageInfo.version;
