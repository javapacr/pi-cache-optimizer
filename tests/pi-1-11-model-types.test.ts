import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PiModel } from "../src/common.ts";
import { isChatModelEntry } from "../src/common.ts";
import { findLastExactModelDefinition, resolveEffectiveCompatFromConfig } from "../src/compat-config.ts";
import { parseJsonc } from "../src/jsonc.ts";
import { analyzeModelsJsonForMissingEntry, locateModelInJsonc, resolveExplicitCompatValue } from "../src/models-json-fix.ts";
import { planPromptCacheFix, readTargetPromptCache } from "../src/prompt-cache-fix.ts";

// Pi 1.11 matches providers[].models[] entries by (type, id), with an omitted
// type meaning "chat". A same-id image or decision entry is another model and
// must never stand in for the selected chat model.

const MODEL = {
  provider: "openrouter", id: "openrouter/auto", name: "auto", api: "openai-completions",
  baseUrl: "https://openrouter.ai/api/v1", reasoning: false, input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 8192,
} as unknown as PiModel;

const CHAT_ENTRY = { id: "openrouter/auto", type: "chat", compat: { promptCacheKeyMode: "disabled" } };
const IMAGE_ENTRY = { id: "openrouter/auto", type: "image", api: "openrouter-images", output: ["image"] };

function config(models: unknown[]): string {
  return JSON.stringify({ providers: { openrouter: { compat: { promptCacheKeyMode: "auto" }, models } } }, null, 2);
}

describe("Pi 1.11 image/classifier models[] entries sharing a chat model's id", () => {
  test("isChatModelEntry: omitted type and \"chat\" are chat", () => {
    assert.equal(isChatModelEntry({ id: "a" }), true);
    assert.equal(isChatModelEntry({ id: "a", type: "chat" }), true);
    assert.equal(isChatModelEntry({ id: "a", type: "image" }), false);
    assert.equal(isChatModelEntry({ id: "a", type: "classifier" }), false);
    assert.equal(isChatModelEntry(undefined), true);
  });

  for (const [label, models] of [
    ["chat first", [CHAT_ENTRY, IMAGE_ENTRY]],
    ["image first", [IMAGE_ENTRY, CHAT_ENTRY]],
    ["classifier last", [{ ...CHAT_ENTRY, type: undefined }, { id: "openrouter/auto", type: "classifier", api: "pi-decision" }]],
  ] as const) {
    test(`effective compat comes from the chat entry (${label})`, () => {
      const parsed = JSON.parse(config([...models]));
      assert.equal(findLastExactModelDefinition(parsed.providers.openrouter.models, MODEL.id)?.compat !== undefined, true);
      assert.equal((resolveEffectiveCompatFromConfig(MODEL, parsed) as Record<string, unknown>).promptCacheKeyMode, "disabled");
      assert.deepEqual(resolveExplicitCompatValue(parsed, "openrouter", MODEL.id, "promptCacheKeyMode"), { source: "model", value: "disabled" });
    });

    test(`fix prompt-cache writes into the chat entry (${label})`, () => {
      const text = config([...models]);
      const plan = planPromptCacheFix(text, "openrouter", MODEL.id, { short: 300 });
      assert.ok(!("error" in plan), "error" in plan ? plan.error : "");
      assert.equal(plan.placement, "model");
      assert.equal(plan.locationLabel, 'providers["openrouter"].models[id="openrouter/auto"].promptCache');
      const modified = parseJsonc(plan.modifiedText) as { providers: { openrouter: { models: Array<Record<string, unknown>> } } };
      for (const entry of modified.providers.openrouter.models) {
        if (isChatModelEntry(entry)) assert.deepEqual(entry.promptCache, { short: 300 });
        else assert.equal(entry.promptCache, undefined, "image/classifier entry must stay untouched");
      }
      assert.deepEqual(readTargetPromptCache(modified, "openrouter", MODEL.id, "model"), { short: 300 });
    });
  }

  test("fix prompt-cache with only a same-id image entry targets modelOverrides for the built-in chat model", () => {
    const text = config([IMAGE_ENTRY]);
    const plan = planPromptCacheFix(text, "openrouter", MODEL.id, { short: 300 });
    assert.ok(!("error" in plan), "error" in plan ? plan.error : "");
    assert.equal(plan.placement, "modelOverride");
    assert.equal(plan.locationLabel, 'providers["openrouter"].modelOverrides["openrouter/auto"].promptCache');
    const modified = parseJsonc(plan.modifiedText) as { providers: { openrouter: { models: Array<Record<string, unknown>> } } };
    assert.equal(modified.providers.openrouter.models[0].promptCache, undefined);
  });

  test("locateModelInJsonc skips image entries, excludes them from siblings and refuses an unreadable type", () => {
    const location = locateModelInJsonc(config([IMAGE_ENTRY, { id: "other" }, CHAT_ENTRY]), "openrouter", MODEL.id);
    assert.ok(location);
    assert.deepEqual(location.allModelIds, ["other", "openrouter/auto"]);
    assert.equal(locateModelInJsonc(config([IMAGE_ENTRY]), "openrouter", MODEL.id), undefined);
    assert.equal(locateModelInJsonc(config([{ ...CHAT_ENTRY, type: 1 }]), "openrouter", MODEL.id), undefined);
  });

  test("a same-id image entry does not hide a missing chat entry", () => {
    assert.equal(analyzeModelsJsonForMissingEntry(config([IMAGE_ENTRY]), "openrouter", MODEL.id)?.scenario, "model_missing");
    assert.equal(analyzeModelsJsonForMissingEntry(config([IMAGE_ENTRY, CHAT_ENTRY]), "openrouter", MODEL.id), undefined);
  });
});
