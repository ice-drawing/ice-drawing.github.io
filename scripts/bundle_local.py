#!/usr/bin/env python3
"""Pack the local-only (gitignored) glyph sets, e.g. the Noun Project, into an Obsidian vault for the plugin.

    python3 scripts/bundle_local.py /path/to/vault

Writes <vault>/ice-drawing-pack-local/, which the plugin loads on top of its downloaded glyph pack. Run it again
after adding icons. These icons are licensed for your own use: don't put the folder anywhere public.

manifest.json there lists the sources, their shard index, the site's source order, and for each of the site's
paths the file holding it and its size. Files are named by their hash, so a folder that has only partly synced
can't mix old and new: the plugin ignores it until every listed file is there.
"""
import hashlib, json, sys
from pathlib import Path

from bundle_svgs import ROOT, build

FOLDER = "ice-drawing-pack-local"


def main():
    if len(sys.argv) != 2 or not (Path(sys.argv[1]) / ".obsidian").is_dir():
        sys.exit("usage: bundle_local.py VAULT (a folder containing .obsidian)")
    out = Path(sys.argv[1]) / FOLDER
    out.mkdir(exist_ok=True)
    try: old = json.loads((out / "manifest.json").read_text(encoding="utf-8"))["files"]
    except (OSError, ValueError, KeyError): old = {}

    bundles, stamps = build(out, local=True)
    all_sources = json.loads((ROOT / "data/sources.json").read_text(encoding="utf-8"))
    sources, files = [], {}
    for name in stamps:
        path = ROOT / name
        if path.is_file():  # a source's index; the other names are shards, already in `out`
            src = next(s for s in all_sources if (ROOT / "data" / s["url"]).resolve() == path.resolve())
            body = path.read_bytes()
            copy = f"{src['id']}-index-{hashlib.sha256(body).hexdigest()[:16]}{path.suffix}"
            (out / copy).write_bytes(body)
            sources.append({k: v for k, v in src.items() if k != "crops"})
            files[name] = {"f": copy, "n": len(body)}
        else:
            files[name] = {"f": name, "n": stamps[name][1]}
    if not sources: sys.exit("no local-only sources found")

    manifest = {"format": 1, "order": [s["id"] for s in all_sources], "sources": sources, "bundles": bundles, "files": files}
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    keep = {x["f"] for x in files.values()}
    for x in old.values():
        if x["f"] not in keep: (out / x["f"]).unlink(missing_ok=True)

    sizes = [x["n"] for x in files.values()]
    print(f"wrote {', '.join(s['id'] for s in sources)} to {out}: {len(sizes)} files, "
          f"{sum(sizes) / 1e6:.1f} MB, largest {max(sizes) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
