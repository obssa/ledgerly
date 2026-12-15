"""Line coverage by area, as a Markdown table (.github/workflows/coverage.yml).

python3 scripts/coverage_summary.py api clover.xml
python3 scripts/coverage_summary.py web coverage-summary.json
"""
import collections
import json
import sys
import xml.etree.ElementTree as ET


def api(path):
    """Each file under app/ with its executable and executed lines, from PHPUnit's Clover report."""
    for file in ET.parse(path).getroot().iter("file"):
        metrics = file.find("metrics")
        name = file.get("name").replace("\\", "/").split("/apps/api/app/", 1)[-1]
        yield name, int(metrics.get("statements")), int(metrics.get("coveredstatements"))


def web(path):
    """Each file under src/ with the same two numbers, from the test runner's JSON summary."""
    with open(path, encoding="utf-8") as report:
        for name, numbers in json.load(report).items():
            if name != "total":
                yield name.replace("\\", "/").split("/apps/web/src/", 1)[-1], numbers["lines"]["total"], numbers["lines"]["covered"]


def area(name):
    """Domain/Ledger, Http/Controllers, app, lib: two levels under Domain and Http, else one."""
    parts = name.split("/")
    depth = 2 if parts[0] in ("Domain", "Http") and len(parts) > 2 else 1
    return "/".join(parts[:depth]) if len(parts) > 1 else "(top level)"


def percent(covered, total):
    return f"{100 * covered / total:.1f}%" if total else "n/a"


def main():
    kind, path = sys.argv[1:]
    areas, untouched = collections.defaultdict(lambda: [0, 0]), 0
    for name, total, covered in {"api": api, "web": web}[kind](path):
        areas[area(name)][0] += total
        areas[area(name)][1] += covered
        untouched += total > 0 and covered == 0
    total, covered = (sum(numbers[i] for numbers in areas.values()) for i in (0, 1))
    if not total:
        sys.exit(f"No lines in {path}: nothing was measured.")
    print(f"## {kind}: {percent(covered, total)} of lines ({covered:,} of {total:,})\n")
    print(f"Files no test runs at all: {untouched}\n")
    print("| Area | Covered | Lines | Run by tests |\n|---|---|---|---|")
    for name, (lines, hit) in sorted(areas.items(), key=lambda item: -item[1][0]):
        print(f"| {name} | {percent(hit, lines)} | {lines:,} | {hit:,} |")


if __name__ == "__main__":
    main()
