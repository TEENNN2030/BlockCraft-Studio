/**
 * Target Minecraft Bedrock Edition version locked across schemas, builders, and AI prompts.
 */
export const TARGET_BEDROCK_VERSION = "1.21.50" as const;
export const TARGET_FORMAT_VERSION = "1.21.50" as const;
export const TARGET_MIN_ENGINE_VERSION: [number, number, number] = [1, 21, 50];

/** Standard Bedrock namespaced identifier, e.g. `myteam:ruby_sword`. */
export const IDENTIFIER_REGEX = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/;

/** Standard namespace prefix, e.g. `myteam`. */
export const NAMESPACE_REGEX = /^[a-z][a-z0-9_]{1,31}$/;

/** Standard short asset name, e.g. `ruby_sword`. */
export const SHORT_NAME_REGEX = /^[a-z][a-z0-9_]{0,63}$/;

/** Minimal valid 1x1 purple PNG (base64) used as a placeholder texture for new items. */
export const PLACEHOLDER_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
