"""Build the Graphify knowledge graph for active my-abi sub-projects.

Excludes legacy/stale directories and files listed in AGENTS.md
(ex-ui/, gem.md, mini-editor/SKILL.md, mini-editor/{art,schema,README}.md,
mini-editor/src-tauri/gen/, node/docs/, etc.) so agents get a clean,
accurate AST + structural graph in graphify-out/.
"""

from __future__ import annotations

import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

from graphify import analyze, build, cluster, export, extract, report, wiki
from graphify.exporters import html as html_exporter

REPO_ROOT = Path(__file__).resolve().parent.parent

ACTIVE_CODE_ROOTS = [
    "mini-editor/src",
    "mini-editor/src-tauri/src",
    "go",
    "node/src",
    "web/src",
]

EXCLUDED_SEGMENTS = {
    "ex-ui",
    "node_modules",
    "dist",
    "dist-ssr",
    "target",
    "build",
    ".git",
    ".pnpm-store",
    ".archify",
    ".agents",
    "graphify-out",
    "coverage",
    "__pycache__",
}

EXCLUDED_RELATIVE_PATHS = {
    "gem.md",
    "mini-editor/SKILL.md",
    "mini-editor/art.md",
    "mini-editor/schema.md",
    "mini-editor/README.md",
}

EXCLUDED_PREFIXES = (
    "ex-ui/",
    "node/docs/",
    "mini-editor/src-tauri/gen/",
    "docs/diagrams/",
)

CODE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cjs", ".go", ".rs"}


def is_excluded(path: Path) -> bool:
    rel = path.relative_to(REPO_ROOT).as_posix()
    if rel in EXCLUDED_RELATIVE_PATHS:
        return True
    if rel.startswith(EXCLUDED_PREFIXES):
        return True
    parts = set(path.relative_to(REPO_ROOT).parts)
    if parts & EXCLUDED_SEGMENTS:
        return True
    return False


def collect_active_code_files() -> list[Path]:
    files: list[Path] = []
    for root_rel in ACTIVE_CODE_ROOTS:
        root_dir = REPO_ROOT / root_rel
        if not root_dir.exists():
            continue
        for p in extract.collect_files(root_dir, root=REPO_ROOT):
            if p.suffix.lower() not in CODE_SUFFIXES:
                continue
            if not is_excluded(p):
                files.append(p)
    # Deterministic order, deduplicated
    return sorted(set(files))


def label_communities(G, communities: dict[int, list[str]]) -> dict[int, str]:
    labels: dict[int, str] = {}
    for cid, nids in communities.items():
        dirs: Counter[str] = Counter()
        for nid in nids:
            src = str(G.nodes[nid].get("source_file", "")).replace("\\", "/")
            if not src:
                continue
            parts = [p for p in src.split("/") if p and p != "."]
            if len(parts) >= 2:
                dirs[f"{parts[0]}/{parts[1]}"] += 1
            elif parts:
                dirs[parts[0]] += 1
        if dirs:
            top = ", ".join(k for k, _ in dirs.most_common(2))
            labels[cid] = f"Community {cid}: {top}"
        else:
            labels[cid] = f"Community {cid}"
    return labels


def current_commit() -> str | None:
    try:
        res = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        )
        return res.stdout.strip() or None
    except Exception:
        return None


def main() -> int:
    out_dir = REPO_ROOT / "graphify-out"
    cache_dir = out_dir / "cache"
    wiki_dir = out_dir / "wiki"
    out_dir.mkdir(parents=True, exist_ok=True)

    code_files = collect_active_code_files()
    if not code_files:
        print("ERROR: No active code files found.", file=sys.stderr)
        return 1

    print(f"Scanning {len(code_files)} active code files across {len(ACTIVE_CODE_ROOTS)} roots...")
    extraction = extract.extract(code_files, cache_root=cache_dir, root=REPO_ROOT)

    G = build.build_from_json(extraction, directed=False, root=REPO_ROOT, dedup=True)
    communities = cluster.cluster(G, cache_dir=cache_dir)
    cohesion = cluster.score_all(G, communities)
    community_labels = label_communities(G, communities)
    god_nodes = analyze.god_nodes(G, top_n=12)
    surprises = analyze.surprising_connections(G, communities=communities, top_n=8)
    questions = analyze.suggest_questions(G, communities, community_labels, top_n=6)

    total_words = 0
    for p in code_files:
        try:
            total_words += len(p.read_text(encoding="utf-8", errors="ignore").split())
        except OSError:
            pass

    detection_result = {
        "files": {"code": [p.relative_to(REPO_ROOT).as_posix() for p in code_files]},
        "total_files": len(code_files),
        "total_words": total_words,
    }
    token_cost = {"input": 0, "output": 0}
    commit_sha = current_commit()

    graph_json_path = out_dir / "graph.json"
    export.to_json(
        G,
        communities,
        str(graph_json_path),
        force=True,
        built_at_commit=commit_sha,
        community_labels=community_labels,
    )

    report_md = report.generate(
        G,
        communities,
        cohesion,
        community_labels,
        god_nodes,
        surprises,
        detection_result,
        token_cost,
        str(REPO_ROOT),
        suggested_questions=questions,
        built_at_commit=commit_sha,
    )
    (out_dir / "GRAPH_REPORT.md").write_text(report_md, encoding="utf-8")

    html_exporter.to_html(
        G,
        communities,
        str(out_dir / "graph.html"),
        community_labels=community_labels,
        node_limit=10000,
    )

    wiki.to_wiki(
        G,
        communities,
        wiki_dir,
        community_labels=community_labels,
        cohesion=cohesion,
        god_nodes_data=god_nodes,
    )

    data = json.loads(graph_json_path.read_text(encoding="utf-8"))
    leaks = [
        n for n in data.get("nodes", [])
        if "ex-ui" in str(n.get("source_file", "")).replace("\\", "/")
    ]
    print(
        f"Done: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, "
        f"{len(communities)} communities, ex-ui leaks={len(leaks)}"
    )
    return 0 if len(leaks) == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
