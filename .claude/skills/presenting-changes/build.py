"""Build the changes page: page.html + a data JSON + the repository's diff -> one self-contained HTML file.

    python build.py <data.json> <out.html> [--base <rev>] [--repo <path>]

--base is the revision the diff starts from (default HEAD: everything uncommitted, staged or not, and untracked
files). The data JSON's "skip" maps a path to a note shown instead of its diff (generated files, images).
"""
import argparse, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def git(repo, *args):
    return subprocess.run(["git", "-c", "core.safecrlf=false", "-c", "core.quotepath=false", *args], cwd=repo,
                          capture_output=True, encoding="utf-8", errors="replace").stdout


def numstat(text):
    for line in text.splitlines():
        a, d, path = line.split("\t", 2)
        yield path, (int(a) if a != "-" else 0), (int(d) if d != "-" else 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data"); ap.add_argument("out")
    ap.add_argument("--base", default="HEAD"); ap.add_argument("--repo", default=".")
    o = ap.parse_args()
    repo = git(o.repo, "rev-parse", "--show-toplevel").strip() or o.repo
    data = json.load(open(o.data, encoding="utf-8"))
    skip = data.get("skip", {})

    files = {}
    for path, a, d in numstat(git(repo, "diff", o.base, "--numstat", "--no-renames")):
        e = {"add": a, "del": d, "new": False, "note": skip.get(path)}
        if path not in skip:
            args = ["diff", o.base, "--no-renames", "--no-color", "-U3"]
            e["lines"] = git(repo, *args, "--", path)
            e["words"] = git(repo, *args, "--word-diff=porcelain", "--", path)
            e["new"] = "\nnew file mode" in e["lines"][:400]
        files[path] = e
    for path in git(repo, "ls-files", "--others", "--exclude-standard").splitlines():
        args = ["diff", "--no-index", "--no-color", "-U3"]
        lines = git(repo, *args, "--", os.devnull, path)
        n = sum(1 for l in lines.splitlines() if l.startswith("+") and not l.startswith("+++"))
        e = {"add": n, "del": 0, "new": True, "note": skip.get(path)}
        if path not in skip:
            e["lines"] = lines
            e["words"] = git(repo, *args, "--word-diff=porcelain", "--", os.devnull, path)
        files[path] = e

    listed = {p for t in data["themes"] for p in t.get("files", [])}
    for label, paths in (("not in the diff:", listed - set(files)), ("in no theme:", set(files) - listed - set(skip))):
        if paths:
            print(label, *sorted(paths), sep="\n  ", file=sys.stderr)

    def js(v):
        return (json.dumps(v, ensure_ascii=False).replace("<", "\\u003c")
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))

    page = open(os.path.join(HERE, "page.html"), encoding="utf-8").read()
    title = data["title"].replace("&", "&amp;").replace("<", "&lt;")
    page = (page.replace("__TITLE__", title)
                .replace("/*__DATA__*/null", js(data))
                .replace("/*__DIFFS__*/null", js(files)))
    open(o.out, "w", encoding="utf-8").write(page)
    print(f"{len(files)} files, {len(data['themes'])} themes, {len(page) // 1024} KB -> {o.out}")


main()
