# Authoring a pack

## Adding a pack

```bash
mkdir -p packs/<slug>/overrides
$EDITOR packs/<slug>/pack.json
```

The directory name and the `slug` field must match — the build refuses to
continue otherwise, since the slug becomes part of the published manifest URL.

## `pack.json`

| Field | Required | Notes |
|---|---|---|
| `slug` | yes | Matches the directory name. Appears in URLs and filenames. |
| `name` | yes | Display name. Becomes `serverName` in the launcher manifest. |
| `version` | yes | Semver. Bump on every release; it names the artifacts. |
| `summary` | no | One-line description. A string, or a `{ locale: text }` map — see below. |
| `minecraft` | yes | Exact Minecraft version, e.g. `26.2`. |
| `loader.type` | yes | `fabric`, `quilt`, `forge` or `neoforge`. |
| `loader.version` | yes | Pin it — an unpinned loader makes builds irreproducible. |
| `recommendedRamMb` | no | Shown to players. Defaults to 4096. |
| `unlisted` | no | Keep a pack still in development out of the published catalogue. See below. |
| `server` | no | `{ ip, port }` for the launcher's Quick-Connect button, and the entry written into `servers.dat`. |
| `serverListName` | no | Name shown in Minecraft's multiplayer list. Takes `§` formatting codes. Defaults to `name`. |
| `mods` | no | See below. |
| `resourcePacks` | no | Same shape as `mods`. |
| `shaders` | no | Same shape as `mods`. |

> All four loaders install. Fabric and Quilt are a profile JSON fetched over
> HTTP; Forge and NeoForge ship a Java installer that has to be **run**, because
> it patches and remaps the vanilla jar on the player's machine. That takes
> minutes rather than seconds on a first install, and it needs a JVM — the
> launcher downloads one if the player has none.
>
> For both of them `loader.version` is the **plain build number** —
> `21.1.248`, not `1.21.1-21.1.248`. The launcher composes the Maven
> coordinate itself, and prefixing it here produces a URL that does not exist.
>
> A **Quilt** pack is made of Fabric's mods as much as of its own: Quilt Loader
> runs them, and most are tagged for Fabric alone. `lock.mjs` therefore takes a
> build tagged for either, and `check-deps.mjs` holds every `fabricloader`
> requirement to the Fabric Loader version that Quilt Loader says it stands in
> for.

## A pack that is not ready yet

Set `"unlisted": true` while a pack is still being built.

```jsonc
{ "slug": "ravenforge", "unlisted": true }
```

It changes one thing: `node scripts/build.mjs` with no arguments skips the pack.
That sweep is what CI runs on every push to `main`, and its `dist/` is what
`deploy-pages` publishes — replacing the **whole** site, so a pack that reaches
`dist/` is a pack the launcher offers to everyone who opens it.

Nothing else changes. The pack is still validated, still locked, still checked
for dependency resolution — being unfinished is not a reason to let it rot.

**Naming the slug overrides the flag**, and that is the point: `node
scripts/build.mjs ravenforge --with-zip` builds it for testing, and a
`ravenforge-v*` tag releases it, because both said which pack they meant.

Publishing it for real is deleting the line. Do that in the commit that releases
it, not before — until `main` has the pack, keeping the flag is the only thing
standing between a half-finished pack and every launcher's pack list.

## The two sample packs

`packs/sample-quilt` and `packs/sample-forge` are small on purpose and stay
`unlisted` for good. No White Ravens server runs Quilt or Forge, so these are
what those two loaders are tried with: a handful of mods, a shader together
with the mod that reads it, a resource pack and one settings file — between
them, every kind of entry a manifest has. They are also the shortest
definitions here to start a new pack from.

To try one in Raven Forge, build it by name and import the pack file:

```bash
node scripts/build.mjs sample-forge
# in the launcher: new profile → Import → "A pack file (.mrpack)" —
#   dist/sample-forge/sample-forge-0.1.0.mrpack
```

The manifest route needs the build served, because a manifest names the address
of every settings file it carries:

```bash
PACK_BASE_URL=http://127.0.0.1:8765 node scripts/build.mjs sample-forge
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
# in the launcher: new profile → Import → "A pack link" —
#   http://127.0.0.1:8765/sample-forge/manifest.json
```

Built like that the manifest is unsigned and comes from your own machine. A
launcher with no trusted keys added installs it and says it is unsigned; one
with keys added refuses it until it is signed with one of them
(`node scripts/sign.mjs dist/sample-forge/manifest.json <your key>`).

## Entries

**From Modrinth** — the normal case:

```jsonc
{ "slug": "sodium" }                                   // newest stable release
{ "slug": "sodium", "version": "mc26.2-0.9.1-fabric" } // pinned
{ "slug": "sodium", "allowPrerelease": true }          // opt into alpha/beta
```

`version` matches Modrinth's `version_number` first and its opaque version `id`
second, so either works.

**From a URL** — for anything Modrinth does not host:

```jsonc
{
  "url": "https://files.example.net/mods/raven-rules-1.0.0.jar",
  "name": "Raven Server Rules",
  "version": "1.0.0",
  "id": "raven-rules"
}
```

The build hashes whatever it downloads, so URL entries are just as
integrity-checked as Modrinth ones — but the URL must stay reachable, because
that is what players fetch from.

**`reason`** is ignored by the build. Use it: in six months it is the only
record of why a mod is in the list.

## Client and server sides

Each entry gets a `side` — `client`, `server` or `both` — which decides where it
ships. Omit it and it is inferred from Modrinth's `client_side`/`server_side`:
`unsupported` on one side pins it to the other, otherwise `both`.

Set it explicitly when the inference is wrong, which is common — Modrinth marks
plenty of client UI mods as server-*optional*:

```jsonc
{ "slug": "jade", "side": "client", "reason": "HUD overlay; nothing for a server to do" }
{ "slug": "spark", "side": "server" }
{ "slug": "lithium" }                  // inferred "both" — correct
```

`lock.mjs` prints the resolved side for every entry and a per-pack summary, so
review it after locking.

The split is enforced everywhere: the launcher manifest and `.mrpack` omit
`server`-only entries, and the server zip omits `client`-only ones. A client
never downloads `server.properties`, and a server never gets a minimap.

## Summaries in more than one language

`summary` takes a plain string, or a map keyed by locale:

```jsonc
"summary": {
  "pl": "Klasyczny Minecraft z kilkoma modami Quality of Life.",
  "en": "Classic Minecraft with a handful of quality-of-life mods."
}
```

The launcher renders whichever language the player selected in its settings,
falling back to `en` and then to whatever the map has. That is the whole reason
the map exists — a plain string is shown to everybody regardless of the
setting, and is read as English.

Give `en` whenever you give a map; `validate.mjs` insists on it. The `.mrpack`
format has a single `summary` field with no language beside it, and it is read
by Prism, ATLauncher and the Modrinth app rather than by us, so that is the
language those readers get.

Two fields come out the other side, and the duplication is deliberate:

| in `packs.json` | value | who reads it |
|---|---|---|
| `summary` | one language, flat | launchers released before this field existed |
| `summaryI18n` | the whole map | current launchers |

A launcher that predates `summaryI18n` parses `summary` as a string and rejects
the entire catalogue if it finds an object — the player gets an empty pack list,
not merely a missing description. So the flat field stays a string forever. It
is built from `LEGACY_SUMMARY_LOCALE` in `build.mjs`; changing that constant
changes what those launchers show without anyone updating anything.


## Overrides

Three directories, mirroring the `.mrpack` layout. Paths are relative to the
instance root.

| Directory | Ships to |
|---|---|
| `overrides/` | both packs |
| `client-overrides/` | client pack only |
| `server-overrides/` | server pack only |

```
packs/ravenclassic/
├── overrides/config/sodium.json   → both
├── client-overrides/options.txt   → client only
└── server-overrides/server.properties → server only
```

Each format carries them differently — the launcher manifest as `configFiles[]`
(fetched from the published URL, hash-verified), the `.mrpack` under
`overrides/`, and the zips at the archive root.

> Overrides are **defaults, not policy**. Raven Forge writes one when the
> profile is missing it or when this pack changed it since the last sync, and
> otherwise leaves it alone — so `options.txt` sets a new player up without
> resetting a returning one's keybinds. Change the file in the pack and every
> player gets the new version; that is the trade, and it means an override is
> the wrong home for anything a player is expected to keep tuning.
>
> Older launcher builds re-applied every override on every sync, and other
> launchers apply them once at import and never again. Neither reads a file back
> to see what the player did with it, so ship only what the pack needs to own.

### servers.dat, which you do not write

Set `server` and the build generates `servers.dat` into the client overrides, so
a fresh install opens Multiplayer with the server already listed instead of
asking the player to type an address.

It is generated rather than committed on purpose: the address then lives in
`pack.json` and nowhere else. A checked-in binary would be free to drift from
it, and nothing in the build could tell.

`serverListName` decorates the entry — Minecraft renders `§` formatting codes in
that name, so `§d§lWhite Ravens §7§lClassic` shows coloured and bold. Keep it
separate from `name`, which is what the launcher displays and should stay plain.

The list **icon** is not in this file. Put a 64×64 `server-icon.png` in
`server-overrides/` and the server hands it to every client on the first ping;
baking a copy into each install only creates something that goes stale the day
the icon changes.

> `servers.dat` is an override, so the usual rule applies: Raven Forge writes it
> when the profile has none or when the pack changed it, and otherwise leaves it
> alone. Changing the address later therefore replaces the player's whole server
> list, that one included. Worth doing when the server moves; not worth churning
> for a cosmetic tweak.

### server-resourcepack/

A fourth directory, and not an override at all: it is a resource pack the
**server** hands to every client that joins.

```
packs/ravenclassic/server-resourcepack/
├── pack.mcmeta
└── assets/ravenclassic/lang/pl_pl.json
```

`build.mjs` zips it, hashes it, publishes it as a release asset and writes the
URL, the sha1 and `require-resource-pack=true` into the `server.properties`
that goes out in the server zip. Nothing else has to be configured, and
anything already written for those keys is replaced — a hand-edited hash that
disagrees with the shipped archive does not fail a build, it fails every
player's login on a server that is by then already live.

Use it for client-side content the **server** owns, and the guide book is the
example that forced it into existence. Modonomicon books are data-driven, so
the book itself is a datapack the server syncs to whoever joins — but the text
it renders is a translation file, and translation files only exist client-side.
Shipped as a client override it reached players who arrived through Raven Forge
and nobody else, so anyone on Prism read the guide as raw translation keys. Sent
by the server it reaches everyone, and it ships from the same build as the book,
so the two cannot drift.

The URL points at the release asset rather than the copy on Pages, deliberately.
Release assets never change, so a server still running last month's pack keeps
serving the exact file its own `server.properties` was hashed against. A Pages
URL would have every new release rewrite the bytes underneath it, and a hash
that no longer matches locks out every player on a server that requires the pack.

The consequence is that the release has to exist. A server zip built by hand,
outside CI, carries a placeholder URL and the build says so — start a server
from one and nobody can join.

### pack.mcmeta

A resource pack or data pack shipped in the overrides declares which game it is
for, and current Minecraft wants `min_format`/`max_format` — not the older
`pack_format`/`supported_formats`, which it refuses to read once a pack claims
support past resource format 64 or data format 81:

```json
{ "pack": { "description": "…", "min_format": 88, "max_format": 88 } }
```

A bare integer is `<major>.0` in `min_format` and `<major>.*` in `max_format`,
so one major number covers every point release of that Minecraft version.

The numbers are not guessable and differ between the two pack kinds. Read them
from `version.json` inside the client jar for the version you target —
`pack_version.resource_major` for resource packs, `pack_version.data_major` for
data packs. Minecraft 26.2 is 88 and 107.

Getting this wrong fails quietly in the worst place: the build passes, the sync
passes, and the player finds the pack listed as incompatible and switched off.
`validate.mjs` checks the shape, but only you can check the numbers.

## The lockfile

`packs/<slug>/pack.lock.json` is committed and records the *resolved* state:
exact versions, filenames, CDN URLs, sizes and hashes. `pack.json` says what you
want; the lockfile says what you got.

This is what keeps big packs cheap. Mod jars are never committed — the 67-file
White Ravens Classic is 68 KB of git — and because every URL and hash is already
recorded, `build.mjs` runs entirely offline in a fifth of a second.

Only `lock.mjs` talks to Modrinth. Always commit `pack.json` and `pack.lock.json`
together.

## Workflow

```bash
# 1. edit packs/ravenclassic/pack.json
# 2. resolve — the only step that needs network
node scripts/lock.mjs ravenclassic

# 3. build — offline, milliseconds
node scripts/build.mjs ravenclassic

# 4. commit both files together
git add packs/ravenclassic/
```

Inspect what you built before tagging:

```bash
head -40 dist/ravenclassic/pack.json                    # resolved versions and licenses
node scripts/build.mjs ravenclassic --with-zip          # bundle jars, then:
unzip -l dist/ravenclassic/ravenclassic-1.1.0.zip       # what manual installers get
```

`--with-zip` is the only thing that downloads jars. CI passes it for releases;
skip it locally unless you are testing the launcher-free install path.

### Updating mods

Locking is **conservative**: entries already in the lockfile are kept as they
are, so adding one mod never bumps the other ninety-nine.

```bash
node scripts/lock.mjs ravenclassic            # resolve only new/changed entries
node scripts/lock.mjs ravenclassic --update   # re-resolve everything unpinned
git diff packs/ravenclassic/pack.lock.json    # review exactly what moved
```

Changing `minecraft` or `loader.type` re-resolves everything automatically —
versions from the old target are meaningless.

Bump the pack's own `version` whenever the resolved set changes, then tag:

```bash
git tag ravenclassic-v1.1.0 && git push --tags
```

### When locking fails

Failures are collected and reported together, so one run tells you everything
that needs attention rather than stopping at the first problem.

**"required dependencies are not in the pack"** — a mod needs something you did
not list. The message tells you exactly what to paste into `pack.json`. Do not
work around it; a pack that relies on another launcher's dependency resolution
will break on the manual-install path.

**"no release for Minecraft X"** — the mod has not updated yet. Wait, drop it, or
pin an older Minecraft version for the whole pack. Expect a lot of these right
after a Minecraft release: large tech mods routinely lag by months.

**"Not found on Modrinth"** — wrong slug, or the mod is CurseForge-only. Use the
slug from the project's Modrinth URL; for CurseForge-only mods, host the jar
yourself and add it as a `url` entry.

**"pinned version not found"** — the author pulled or renamed that version. The
error lists recent versions to pick from.

### When the build fails

**"pack.json and pack.lock.json disagree"** — you edited the definition without
re-locking. Run `node scripts/lock.mjs <slug>` and commit both.

## Signing

```bash
node scripts/keygen.mjs ravenpacks      # once; keys/ is gitignored
node scripts/build.mjs ravenclassic
node scripts/sign.mjs dist/ravenclassic/manifest.json keys/ravenpacks.key
```

The signature covers the canonical form of the manifest — object keys sorted at
every level, `signature` itself excluded. That canonicalization is duplicated in
`scripts/lib/canonical.mjs` here and in `canonical.ts` in raven-forge, and the
two must stay byte-identical. If you change one, change both, and re-run the
cross-check in that repo.

White Ravens' packs get a `hybridSignature` as well, with
`--hybrid keys/ravenpacks.hybrid.key`. It covers the manifest with neither
signature in it, and is written first, because `signature` covers it. For a pack
of your own `signature` is enough: the launcher has only White Ravens' hybrid key
built in, and players cannot add one.
