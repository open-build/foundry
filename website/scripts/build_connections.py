#!/usr/bin/env python3
"""Build docs/data/connections.json for the directory's Connections view.

Run after build_startup_index.py. Origins, investors, and programs come from
content/startup-index/connections.json, where every link needs an evidence URL.
Acquirers are read from the "acquired by ..." notes in the directory itself.
"""

from __future__ import annotations

import json
import re
from collections import Counter

from build_startup_index import CONTENT, OUTPUT, REPO_URL, name_key

TARGET = OUTPUT.parent / "connections.json"
KINDS = {"origin", "investor", "acquirer"}
TYPES = {"spinout", "incubated", "founded-by-alumni", "invested", "accelerated", "award"}


def main() -> None:
    directory = json.loads(OUTPUT.read_text(encoding="utf-8"))["companies"]
    by_name = {name_key(c["name"]): c for c in directory}
    source = json.loads((CONTENT / "connections.json").read_text(encoding="utf-8"))

    orgs: dict[str, dict] = {}
    companies: dict[str, dict] = {}
    links: list[dict] = []
    seen = set()

    def add(company_name: str, org_name: str, org: dict, link: dict) -> None:
        key = (name_key(company_name), org_name, link["type"])
        if key in seen:
            return
        seen.add(key)
        match = by_name.get(name_key(company_name))
        name = match["name"] if match else company_name
        entry = {"name": name}
        if match:
            entry.update({k: match[k] for k in ("url", "status", "description") if match.get(k)})
        companies.setdefault(name, entry)
        orgs.setdefault(org_name, {"name": org_name, **org})
        links.append({"company": name, "org": org_name, **link})

    for link in source["links"]:
        org = source["orgs"].get(link["org"])
        if not org or org["kind"] not in KINDS or link["type"] not in TYPES:
            raise SystemExit(f"connections.json: bad organization or type: {link}")
        if not link.get("evidence", "").startswith(("https://", "http://")):
            raise SystemExit(f"connections.json: link needs an evidence URL: {link}")
        details = {k: link[k] for k in ("type", "year", "evidence") if link.get(k)}
        add(link["company"], link["org"], org, details)

    for company in directory:
        note = company.get("note", "")
        for found in re.finditer(r"acquired by (.+?)(?=, \d{4}|;|$)", note):
            year = re.match(r", (\d{4})", note[found.end():])
            # Split joint buyers, but not a single name such as "Johnson and Johnson, 2010".
            for buyer in re.split(r" and (?=[A-Z])", found[1].strip()):
                link = {"type": "acquired", "evidence": company.get("evidence", REPO_URL)}
                if year:
                    link["year"] = int(year[1])
                add(company["name"], buyer.strip(), {"kind": "acquirer"}, link)

    TARGET.write_text(json.dumps({"orgs": orgs, "companies": companies, "links": links},
                                 ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{TARGET}: {len(links)} links, {dict(Counter(o['kind'] for o in orgs.values()))}")


if __name__ == "__main__":
    main()
