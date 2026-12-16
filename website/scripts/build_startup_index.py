#!/usr/bin/env python3
"""Build the regional startup directory (docs/data/startups.json).

Sources, in content/startup-index/:
  portland-startups.rst  snapshot of github.com/portland-startups/docs startups.rst
  additions.json         companies we researched or accepted from the form
  locations.json         cities found on companies' own websites, by company id
  classifications.json   what each active company offers and when it was founded
  overrides.json         optional {company id: {field: value}} corrections

Refresh the snapshot with --fetch. Additions that match a company already in
the snapshot (same name or same website) enrich it instead of duplicating it.
"""

from __future__ import annotations

import argparse
import json
import re
import unicodedata
import urllib.request
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "content" / "startup-index"
RST = CONTENT / "portland-startups.rst"
OUTPUT = ROOT.parent / "docs" / "data" / "startups.json"
RAW_URL = "https://raw.githubusercontent.com/portland-startups/docs/master/startups.rst"
REPO_URL = "https://github.com/portland-startups/docs/blob/master/startups.rst"

SECTIONS = {"Active": "active", "Exited": "exited", "Defunct": "defunct"}
STATUSES = set(SECTIONS.values())
STARTUP_YEARS = 10  # a company founded longer ago than this is a growth company
REGIONS = {
    "portland-metro", "willamette-valley", "central-oregon", "southern-oregon",
    "oregon-coast", "eastern-oregon-gorge", "sw-washington", "washington", "idaho",
}
CITY_REGIONS = {
    "willamette-valley": "Albany Carlton Corvallis Dallas Dundee Eugene Independence Keizer Lebanon McMinnville Monmouth "
                         "Newberg Philomath Salem Silverton Springfield Woodburn",
    "central-oregon": "Bend Madras Prineville Redmond Sisters",
    "southern-oregon": "Ashland Jacksonville Medford Phoenix Roseburg Talent|Central Point|Grants Pass|Klamath Falls",
    "oregon-coast": "Astoria Florence Newport Seaside Tillamook|Cannon Beach|Coos Bay|Lincoln City",
    "eastern-oregon-gorge": "Enterprise Joseph Mosier Ontario Pendleton|Baker City|Hood River|La Grande|The Dalles",
}
REGION_BY_CITY = {
    city: region
    for region, names in CITY_REGIONS.items()
    for part, group in enumerate(names.split("|"))
    for city in (group.split() if part == 0 else [group])
}
# Hosts many unrelated companies share, so a matching host proves nothing.
SHARED_HOSTS = {"github.com", "apps.apple.com", "linkedin.com", "facebook.com", "instagram.com", "kickstarter.com"}


def slugify(name: str) -> str:
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def name_key(name: str) -> str:
    text = re.sub(r"^the\s+|,?\s+(inc|llc|corp|co|pbc)\.?$", "", name.strip(), flags=re.I)
    return slugify(text).replace("-", "")


def host(url: str) -> str:
    value = (urlparse(url).hostname or "").lower().removeprefix("www.")
    return "" if value in SHARED_HOSTS else value


def parse_rst(text: str) -> list[dict]:
    lines = text.splitlines()
    status = None
    companies = []
    for index, line in enumerate(lines):
        if index + 1 < len(lines) and re.fullmatch(r"-{3,}", lines[index + 1]):
            status = SECTIONS.get(line.strip())
            continue
        if not status or not line.startswith("- "):
            continue
        body = line[2:].strip()
        unicorn = body.endswith("🦄")
        body = body.removesuffix("🦄").strip()
        link = re.match(r"`([^<]+?)\s*<([^>]+)>`__\s*(.*)$", body)
        if link:
            name, url, rest = link.groups()
        else:
            # Only a trailing "(...)" is a note; names can contain parentheses.
            plain = re.match(r"(.+?)(?:\s+(\(.*\)))?$", body)
            name, url, rest = plain.group(1), "", plain.group(2) or ""
        company = {"name": name.strip(), "status": status, "source": "portland-startups"}
        if url.startswith("http"):
            company["url"] = url
        note = rest.strip().removeprefix("(").removesuffix(")").strip()
        if note:
            company["note"] = note
        if unicorn:
            company["unicorn"] = True
        companies.append(company)
    return companies


def check_addition(item: dict) -> None:
    label = item.get("name", "<unnamed>")
    for field in ("name", "url", "city", "state", "region", "category", "description", "evidence"):
        if not item.get(field):
            raise SystemExit(f"additions.json: {label}: missing {field}")
    for field in ("url", "evidence"):
        if not item[field].startswith(("https://", "http://")):
            raise SystemExit(f"additions.json: {label}: {field} must be a web address")
    if item["region"] not in REGIONS:
        raise SystemExit(f"additions.json: {label}: unknown region {item['region']}")
    if item.get("status", "active") not in STATUSES:
        raise SystemExit(f"additions.json: {label}: unknown status {item['status']}")


def label(company: dict, facts: dict | None) -> str | None:
    """Return the company's label, or None for exited and closed companies.

    A label needs evidence. Without a sourced founding year we can't tell a
    startup from a growth company, so the company stays unclassified.
    """
    if company["status"] != "active":
        return None
    if not facts or not facts.get("independent", True):
        return "unclassified"
    if facts["offer"] == "local":
        return "local"
    if facts["offer"] == "product" and company.get("founded"):
        age = date.today().year - company["founded"]
        return "startup" if age <= STARTUP_YEARS else "growth"
    return "unclassified"


def build() -> dict:
    companies = parse_rst(RST.read_text(encoding="utf-8"))
    by_name = {name_key(c["name"]): c for c in companies}
    by_host = {host(c["url"]): c for c in companies if host(c.get("url", ""))}

    additions_path = CONTENT / "additions.json"
    additions = json.loads(additions_path.read_text(encoding="utf-8")) if additions_path.exists() else []
    for item in additions:
        check_addition(item)
        match = by_name.get(name_key(item["name"])) or by_host.get(host(item["url"]))
        if match:
            for key, value in item.items():
                match.setdefault(key, value)
            continue
        company = {"status": "active", **item, "source": item.get("source", "foundry-research")}
        companies.append(company)
        by_name[name_key(company["name"])] = company
        if host(company["url"]):
            by_host[host(company["url"])] = company

    used = Counter()
    for company in companies:
        base = slugify(company["name"]) or "company"
        used[base] += 1
        company["id"] = base if used[base] == 1 else f"{base}-{used[base]}"

    by_id = {c["id"]: c for c in companies}
    locations_path = CONTENT / "locations.json"
    if locations_path.exists():
        for company_id, place in json.loads(locations_path.read_text(encoding="utf-8")).items():
            company = by_id.get(company_id)
            if not company or company.get("city"):
                continue
            default = "sw-washington" if place["state"] == "WA" else "portland-metro"
            company.update(place, region=REGION_BY_CITY.get(place["city"], default))

    overrides_path = CONTENT / "overrides.json"
    if overrides_path.exists():
        for company_id, changes in json.loads(overrides_path.read_text(encoding="utf-8")).items():
            if company_id not in by_id:
                raise SystemExit(f"overrides.json: no company with id {company_id}")
            by_id[company_id].update(changes)

    facts_path = CONTENT / "classifications.json"
    facts_by_id = json.loads(facts_path.read_text(encoding="utf-8")) if facts_path.exists() else {}
    for company in companies:
        facts = facts_by_id.get(company["id"])
        if facts:
            if facts.get("founded") and not company.get("founded"):
                company["founded"] = facts["founded"]
                company["founded_source"] = facts["founded_source"]
            if facts.get("summary"):
                company.setdefault("description", facts["summary"])
        kind = label(company, facts)
        if kind:
            company["label"] = kind

    companies.sort(key=lambda c: name_key(c["name"]))
    return {
        "updated": date.today().isoformat(),
        "sources": {
            "portland-startups": {"name": "portland-startups/docs on GitHub", "url": REPO_URL},
            "foundry-research": {"name": "First City Foundry research"},
            "submission": {"name": "Submitted to the Index"},
        },
        "counts": dict(Counter(c["status"] for c in companies)),
        "labels": dict(Counter(c["label"] for c in companies if c.get("label"))),
        "companies": companies,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fetch", action="store_true", help="refresh the GitHub snapshot first")
    args = parser.parse_args()
    if args.fetch:
        with urllib.request.urlopen(RAW_URL, timeout=30) as response:
            text = response.read().decode("utf-8")
        if len(parse_rst(text)) < 500:
            raise SystemExit("Fetched list looks wrong (too few companies); snapshot not replaced.")
        RST.write_text(text, encoding="utf-8")
    data = build()
    # One company per line keeps diffs readable without indenting every field.
    rows = ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in data.pop("companies"))
    head = json.dumps(data, ensure_ascii=False)[:-1]
    OUTPUT.write_text(f'{head}, "companies": [\n{rows}\n]}}\n', encoding="utf-8")
    print(f"{OUTPUT}: {data['counts']} {data['labels']}")


if __name__ == "__main__":
    main()
