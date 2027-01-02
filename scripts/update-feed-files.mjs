/**
 * The platform name of the Windows installer in the signed update feed.
 *
 * LatexDo 1 on Windows closes itself for an update but cannot start its update helper,
 * so nothing is installed. It only installs a file whose platform is "windows"; without
 * one it opens the downloads page, where the user gets the installer. LatexDo 2 and
 * later look for this name (currentUpdatePlatform in electron/main.ts).
 */
export const windowsFeedPlatform = "windows-v2";

/** The files of the signed update feed, made from those of the downloads manifest. */
export function updateFeedFiles(files) {
  return files.map((file) =>
    file.platform === "windows" ? { ...file, platform: windowsFeedPlatform } : file,
  );
}
