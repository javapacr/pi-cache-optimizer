// Fork-only (javapacr/pi-cache-optimizer): `/cache-optimizer config retention`, its menu entry and doctor line.
// See docs/fork.md.
import { type PiModel, formatErrorForUser } from "./common.ts";
import { CONFIG_FILE_PATH, configuredCacheRetention, updatePersistedFeatures } from "./config.ts";
import { type CacheRetentionMode, CACHE_RETENTION_MODES, RETENTION_ENV, formatCacheRetentionSetting, parseCacheRetentionMode } from "./fork-retention.ts";
import { syncCacheRetentionEnvForModel } from "./retention-sync.ts";
import { PI_CACHE_RETENTION_ENV } from "./retention.ts";

type SyncContext = Parameters<typeof syncCacheRetentionEnvForModel>[1];

type NotifyContext = { ui: { notify(message: string, type?: "info" | "warning" | "error"): void } };

type SelectContext = { ui: { select(title: string, options: string[]): Promise<string | undefined> } };

export const RETENTION_MENU_ITEM = "Retention — Choose long, short, none, or startup cache retention";

const MODE_MENU: Record<CacheRetentionMode, string> = {
  long: "long — 1-hour cache TTL (upstream default)",
  short: "short — 5-minute cache TTL",
  none: "none — Remove PI_CACHE_RETENTION (Pi core default)",
  startup: "startup — Keep the value Pi started with",
};

export async function writePersistedRetention(mode: CacheRetentionMode, configPath: string = CONFIG_FILE_PATH): Promise<void> {
  await updatePersistedFeatures((features) => (Object.keys(features).length > 0 ? features : undefined), configPath, { retention: mode });
}

export function retentionDoctorLine(): string {
  return `${formatCacheRetentionSetting(configuredCacheRetention())} · ${PI_CACHE_RETENTION_ENV}=${process.env[PI_CACHE_RETENTION_ENV] ?? "(unset)"}`;
}

/** Persist a mode and apply it at once; while the optimizer is disabled the sync keeps the startup value. */
export async function runRetentionCommand(
  requested: string | undefined,
  ctx: NotifyContext & SyncContext,
  selectedModel: PiModel | undefined,
  refreshStatus: () => Promise<void>,
): Promise<void> {
  const mode = parseCacheRetentionMode(requested);
  if (!mode) {
    ctx.ui.notify(`Usage: /cache-optimizer config retention ${CACHE_RETENTION_MODES.join("|")}\nCurrent: ${formatCacheRetentionSetting(configuredCacheRetention())}`, "info");
    return;
  }
  try {
    await writePersistedRetention(mode);
    syncCacheRetentionEnvForModel(selectedModel, ctx);
    await refreshStatus();
    ctx.ui.notify(`✅ ${formatCacheRetentionSetting(configuredCacheRetention())}. Persistent config overrides ${RETENTION_ENV}.`, "info");
  } catch (error) {
    ctx.ui.notify(`❌ Could not update retention: ${formatErrorForUser(error)}`, "error");
  }
}

export async function selectRetentionMode(ctx: SelectContext): Promise<CacheRetentionMode | undefined> {
  const choice = await ctx.ui.select("Cache retention mode", [...CACHE_RETENTION_MODES.map((mode) => MODE_MENU[mode]), "Cancel"]);
  return CACHE_RETENTION_MODES.find((mode) => MODE_MENU[mode] === choice);
}
