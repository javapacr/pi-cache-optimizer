# About this fork

`javapacr/pi-cache-optimizer` is [`jiangge/pi-cache-optimizer`](https://github.com/jiangge/pi-cache-optimizer)
plus one setting. Everything else is upstream's, and stays that way.

## Why it exists

Pi writes Amazon Bedrock prompt caches with a 1-hour TTL whenever `PI_CACHE_RETENTION` is `long`, and offers no
per-model switch for it. A 1-hour cache write costs 2× the base input price, against 1.25× for 5 minutes, so short
or bursty sessions pay more. Upstream forces `long` for Bedrock before every request, overwriting any value Pi
started with. Its only way out is `/cache-optimizer disable`, which turns every other feature off too.

Last checked against upstream 2.10.14 and Pi 1.11.0. The `bedrock:` test in `tests/fork-retention.test.ts` asserts
that upstream still behaves this way, so a sync that makes the fork unnecessary fails there. **If upstream gains a
retention setting, move to it and retire the fork.**

## The retention setting

| Mode | Effect on `PI_CACHE_RETENTION` |
|---|---|
| `long` (default) | Upstream's behaviour, unchanged: `long` for the models upstream chooses, the startup value for the rest. |
| `short` | `short`: 5-minute cache TTL. |
| `none` | Removed: Pi applies its own default (5 minutes). |
| `startup` | The value Pi started with. |

Modes other than `long` apply to every model. In priority order, the mode comes from:

1. The top-level `retention` key in `pi-cache-optimizer-config.json`:
   `{"version":3,"footerMode":"session","retention":"short","features":{"promptRewrite":false}}`.
2. The environment variable `PI_CACHE_OPTIMIZER_RETENTION`.
3. The default, `long`.

`/cache-optimizer config retention long|short|none|startup` writes the key and applies it at once (after
`/cache-optimizer disable`, on the next `enable`). The interactive menu has a `Retention` entry. `config`, the runtime
status and `doctor` show `Retention: <mode> (<source>)`. `config reset` keeps the setting. An invalid value is ignored
alone; the rest of the file still applies. Upstream's parser rejects a file with a `retention` key and falls back to
defaults, so remove the key before going back to the upstream package.

## What the fork changes

New code lives in files upstream does not have, so it cannot conflict. Upstream's files get only the lines that call it.

| File | Change |
|---|---|
| `src/fork-retention.ts`, `src/fork-retention-command.ts`, `tests/fork-retention.test.ts` | The setting, its command and its tests. |
| `src/retention-sync.ts` | A mode other than `long` decides first. This is the one place upstream writes the variable for a model. |
| `src/retention.ts`, `src/config.ts` | The write at load moves from the first file to the second and uses the mode. |
| `src/config.ts`, `src/prompt-cache-key-config.ts` | The config file accepts and keeps `retention`; status lines show it. |
| `src/command.ts`, `src/command-completion.ts`, `tests/review-findings.test.ts` | Command, menu, help, doctor and completion entries. |
| `.pi/extensions/trellis` | Deleted: its `subagent` tool collides with pi-subagents. `.pi/settings.json` stays as upstream has it. |
| `README.md`, `docs/fork.md`, `scripts/sync-upstream.sh` | A pointer, this file and the sync script. |

Do not reformat upstream's files, and leave `version` and `CHANGELOG.md` to upstream.

## Taking upstream updates

```sh
scripts/sync-upstream.sh --check   # what is new, and whether it conflicts
scripts/sync-upstream.sh           # merge into chore/sync-upstream-<version> and run the checks
```

Then push the branch, open a pull request on the fork, and land it with **Create a merge commit**. Never squash or
rebase: Git needs the merge to know which upstream commits the fork already has, and without it the next sync
conflicts on everything. When the check reports a clean merge, GitHub's **Sync fork → Update branch** button does the
same job, but without running the tests first.

- **On a conflict**, take upstream's side and re-add the fork's lines from the table above.
- **After a clean merge**, still look for new writes of `PI_CACHE_RETENTION` in upstream's changes. Upstream 2.10.11
  added one before every request, which would have silently overridden `short`. The `bedrock:` test covers the known hooks.
- `npm run check` needs npm 11 or older: npm 12 changed the `npm pack --json` output that upstream's
  `scripts/check-pack.mjs` reads.
- Do not push upstream's `v*` tags to the fork. They would start the npm publish workflow.
