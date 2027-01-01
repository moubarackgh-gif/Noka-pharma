export { APP_RELEASE_DATE, APP_RELEASE_NOTES, APP_VERSION } from '../shared/appVersion';
export { isNewerVersion } from '../lib/dataCache';

export interface AppVersionInfo {
  version: string;
  releaseDate?: string;
  releaseNotes?: string;
}
