"""Wikidata（CC0）から、受賞者に関わる師弟関係の記述と、人物の日本語名・英語名を取得する。

師弟関係として使うプロパティ:
  P184 博士課程の指導教員 / P185 博士課程の学生
  P1066 師事した人       / P802 弟子
受賞者側に書かれた記述と、相手側に書かれた記述の両方を集める
（片方のページにしか書かれていないことがあるため）。
"""
import json
from datetime import datetime, timezone

import requests

from config import RAW_DIR, USER_AGENT

SPARQL_URL = "https://query.wikidata.org/sparql"
MENTOR_PROPS = ["P184", "P185", "P1066", "P802"]
LABEL_BATCH = 400

# {laureates} に受賞者のQIDを VALUES で埋め込む。{side} で受賞者が主語か目的語かを切り替える。
CLAIMS_QUERY = """
SELECT ?subject ?prop ?object WHERE {{
  VALUES ?laureate {{ {laureates} }}
  VALUES ?prop {{ {props} }}
  {side}
}}
"""
LABELS_QUERY = """
SELECT ?item ?ja ?en ?mul WHERE {{
  VALUES ?item {{ {items} }}
  OPTIONAL {{ ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
  OPTIONAL {{ ?item rdfs:label ?en FILTER(LANG(?en) = "en") }}
  OPTIONAL {{ ?item rdfs:label ?mul FILTER(LANG(?mul) = "mul") }}
}}
"""


def run_sparql(query):
    res = requests.post(
        SPARQL_URL,
        data={"query": query, "format": "json"},
        headers={"User-Agent": USER_AGENT},
        timeout=180,
    )
    res.raise_for_status()
    return res.json()["results"]["bindings"]


def qid(uri):
    return uri.rsplit("/", 1)[-1]


def load_laureate_qids():
    laureates = json.loads((RAW_DIR / "nobel_laureates.json").read_text(encoding="utf-8"))
    return sorted({x["wikidata"]["id"] for x in laureates})


def fetch_claims(laureate_qids):
    values = " ".join(f"wd:{q}" for q in laureate_qids)
    props = " ".join(f"wdt:{p}" for p in MENTOR_PROPS)
    claims = set()
    for side in ["?laureate ?prop ?object . BIND(?laureate AS ?subject)",
                 "?subject ?prop ?laureate . BIND(?laureate AS ?object)"]:
        rows = run_sparql(CLAIMS_QUERY.format(laureates=values, props=props, side=side))
        for r in rows:
            claims.add((qid(r["subject"]["value"]), qid(r["prop"]["value"]), qid(r["object"]["value"])))
    return [{"subject": s, "property": p, "object": o} for s, p, o in sorted(claims)]


def fetch_labels(qids):
    labels = {}
    for i in range(0, len(qids), LABEL_BATCH):
        batch = " ".join(f"wd:{q}" for q in qids[i:i + LABEL_BATCH])
        for r in run_sparql(LABELS_QUERY.format(items=batch)):
            # 英語名がない人は、言語共通の名前（mul）で補う
            labels[qid(r["item"]["value"])] = {
                "ja": r.get("ja", {}).get("value"),
                "en": r.get("en", r.get("mul", {})).get("value"),
            }
    return labels


def save(name, payload):
    out = RAW_DIR / name
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    return out


def main():
    fetched_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    laureate_qids = load_laureate_qids()

    claims = fetch_claims(laureate_qids)
    out = save("wikidata_mentor_claims.json", {"fetched_at": fetched_at, "claims": claims})
    print(f"{len(claims)} claims -> {out}")

    people = sorted(set(laureate_qids) | {c["subject"] for c in claims} | {c["object"] for c in claims})
    labels = fetch_labels(people)
    out = save("wikidata_labels.json", {"fetched_at": fetched_at, "labels": labels})
    print(f"{len(labels)} labels -> {out}")


if __name__ == "__main__":
    main()
