// Limits and patterns. They live here so the runner, the API and the web app
// always agree on them.

/** The agent may take at most this many actions in one run. */
export const MAX_ACTIONS = 20;

/** A screenshot may be at most this many bytes after compression. */
export const MAX_SCREENSHOT_BYTES = 100_000;

/** The same limit, measured in base64 characters (4 characters per 3 bytes). */
export const MAX_SCREENSHOT_BASE64_CHARS = Math.ceil(MAX_SCREENSHOT_BYTES / 3) * 4;

/** A video may be at most this many bytes. */
export const MAX_VIDEO_BYTES = 5_000_000;

/** A console or network log may be at most this many bytes. */
export const MAX_LOG_BYTES = 200_000;

/** At most this many runs are kept. Older ones are deleted. */
export const MAX_STORED_RUNS = 40;

/** A signed callback is rejected if its timestamp is further away than this. */
export const CALLBACK_MAX_SKEW_SECONDS = 300;

/** A run with no news from the runner for this long is marked as an error. */
export const RUN_STALE_AFTER_SECONDS = 15 * 60;

/** A run id is a MongoDB ObjectId: exactly 24 lowercase hex characters. */
export const RUN_ID_PATTERN = /^[a-f0-9]{24}$/;

/**
 * A path inside the demo shop. It must start with exactly one slash.
 * "https://evil.example" and "//evil.example" are both rejected, so an action
 * can never point the browser at another site.
 */
export const SHOP_PATH_PATTERN = /^\/(?!\/)[^\s\\]*$/;
