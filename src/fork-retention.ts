// Fork-only (javapacr/pi-cache-optimizer): the `retention` setting. See docs/fork.md.
// Pure part, below config.ts in the module graph. The command surface is in fork-retention-command.ts.
import { type MutableEnv } from "./common.ts";
import {
  type CacheRetentionEnvSnapshot,
  PI_CACHE_OPTIMIZER_FORCED_RETENTION_ENV,
  PI_CACHE_RETENTION_ENV,
  STARTUP_CACHE_RETENTION_ENV,
  requestLongCacheRetention,
  restoreCacheRetentionEnv,
} from "./retention.ts";

export const RETENTION_ENV = "PI_CACHE_OPTIMIZER_RETENTION";

export const CACHE_RETENTION_MODES = ["long", "short", "none", "startup"] as const;

export type CacheRetentionMode = (typeof CACHE_RETENTION_MODES)[number];

export type CacheRetentionSource = "config" | "env" | "default";

export function parseCacheRetentionMode(value: unknown): CacheRetentionMode | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return CACHE_RETENTION_MODES.find((mode) => mode === normalized);
}

export function resolveCacheRetentionMode(
  configured: CacheRetentionMode | undefined,
  env: MutableEnv = process.env,
): { mode: CacheRetentionMode; source: CacheRetentionSource } {
  if (configured) return { mode: configured, source: "config" };
  const envMode = parseCacheRetentionMode(env[RETENTION_ENV]);
  return envMode ? { mode: envMode, source: "env" } : { mode: "long", source: "default" };
}

/**
 * Put PI_CACHE_RETENTION in the state a mode asks for. `long` is upstream's own
 * write, marker included. The other modes never leave upstream's forced-long
 * marker behind, and `startup` does not write when the value is already right.
 */
export function applyCacheRetentionMode(
  mode: CacheRetentionMode,
  env: MutableEnv = process.env,
  baseline: CacheRetentionEnvSnapshot = STARTUP_CACHE_RETENTION_ENV,
): void {
  if (mode === "long") {
    requestLongCacheRetention(env, baseline);
    return;
  }
  const target: CacheRetentionEnvSnapshot =
    mode === "short" ? { wasSet: true, value: "short" } : mode === "none" ? { wasSet: false } : baseline;
  const isSet = Object.prototype.hasOwnProperty.call(env, PI_CACHE_RETENTION_ENV);
  if (isSet === target.wasSet && env[PI_CACHE_RETENTION_ENV] === target.value) {
    delete env[PI_CACHE_OPTIMIZER_FORCED_RETENTION_ENV];
    return;
  }
  restoreCacheRetentionEnv(target, env);
}

export function formatCacheRetentionSetting(configured: CacheRetentionMode | undefined, env: MutableEnv = process.env): string {
  const { mode, source } = resolveCacheRetentionMode(configured, env);
  return `Retention: ${mode} (${source})`;
}
