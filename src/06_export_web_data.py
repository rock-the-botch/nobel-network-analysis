"""図（docs/ のWebページ）が読み込むJSONを書き出す。

  docs/data/network.json  相関図: 人物・師弟・注目する系譜
  docs/data/map.json      地図: 受賞1件ごとの所属機関の位置、国別の割合
"""
import json

import pandas as pd

from config import OUTPUT_DIR, PROCESSED_DIR, ROOT, TARGET_CATEGORIES

WEB_DATA_DIR = ROOT / "docs" / "data"
SHARE_COUNTRIES = {"USA": "アメリカ", "Germany": "ドイツ", "United Kingdom": "イギリス"}
UNCROWNED_MIN_STUDENTS = 3


def none_if_nan(value):
    return None if pd.isna(value) else value


def build_network(nodes, edges, prizes, tables):
    fields = prizes.groupby("qid")["category_ja"].agg(lambda s: sorted(set(s)))
    first_award = prizes.groupby("qid")["award_year"].min()
    top = tables["top_teachers"].set_index("teacher_qid")

    people = []
    for r in nodes.itertuples():
        people.append({
            "id": r.qid,
            "name": r.name_ja if pd.notna(r.name_ja) else r.name_en,
            "name_en": none_if_nan(r.name_en),
            "role": r.role,
            "fields": fields.get(r.qid, []),
            "award_year": none_if_nan(first_award.get(r.qid)),
            "birth_year": none_if_nan(r.birth_year),
            "death_year": none_if_nan(r.death_year),
            "birth_country": none_if_nan(r.birth_country),
            "laureate_students": int(top["laureate_students"].get(r.qid, 0)),
        })
    for p in people:
        for key in ("award_year", "birth_year", "death_year"):
            if p[key] is not None:
                p[key] = int(p[key])

    links = [{"source": r.teacher_qid, "target": r.student_qid, "kind": r.kind} for r in edges.itertuples()]

    bridges = set(nodes.loc[nodes["role"] == "bridge", "qid"])
    uncrowned = [q for q in top.index if q in bridges and top.at[q, "laureate_students"] >= UNCROWNED_MIN_STUDENTS]
    japan = nodes.loc[(nodes["role"] == "laureate") & (nodes["birth_country"] == "Japan"), "qid"].tolist()

    summary = tables["lineage_summary"].set_index("metric")["value"].to_dict()
    return {
        "nodes": people,
        "links": links,
        "stories": {
            "chain": tables["longest_chain"]["qid"].tolist(),
            "uncrowned": uncrowned,
            "japan": japan,
        },
        "summary": summary,
    }


def build_map(affiliations, people, prizes, tables):
    names = people.set_index("qid").apply(
        lambda r: r["name_ja"] if pd.notna(r["name_ja"]) else r["name_en"], axis=1)
    fields = prizes.set_index(["qid", "award_year", "category"])["category_ja"]
    # 1回の受賞につき、位置が分かる所属機関のうち最初に書かれたもの1つを点にする
    first = affiliations.dropna(subset=["aff_lat"]).drop_duplicates(["qid", "award_year", "category"])
    points = [{
        "year": int(r.award_year),
        "name": names[r.qid],
        "field": fields[(r.qid, r.award_year, r.category)],
        "institution": r.name,
        "city": r.aff_city,
        "country": r.aff_country,
        "lat": round(r.aff_lat, 4),
        "lon": round(r.aff_lon, 4),
    } for r in first.itertuples()]

    shares = tables["country_share_by_decade"]
    share_rows = [{"decade": int(r["decade"]), "prizes": int(r["prizes"]),
                   **{ja: round(float(r[en]), 3) for en, ja in SHARE_COUNTRIES.items()}}
                  for _, r in shares.iterrows()]
    return {"points": sorted(points, key=lambda p: p["year"]), "shares": share_rows,
            "countries": list(SHARE_COUNTRIES.values())}


def write_json(name, payload):
    out = WEB_DATA_DIR / name
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name}: {out.stat().st_size / 1024:.0f} KB")


def main():
    people = pd.read_csv(PROCESSED_DIR / "people.csv")
    prizes = pd.read_csv(PROCESSED_DIR / "prizes.csv")
    prizes = prizes[prizes["category"].isin(TARGET_CATEGORIES)]
    affiliations = pd.read_csv(PROCESSED_DIR / "affiliations.csv")
    affiliations = affiliations[affiliations["category"].isin(TARGET_CATEGORIES)]
    nodes = pd.read_csv(PROCESSED_DIR / "network_nodes.csv")
    edges = pd.read_csv(PROCESSED_DIR / "network_edges.csv")
    tables = {name: pd.read_csv(OUTPUT_DIR / "tables" / f"{name}.csv")
              for name in ["lineage_summary", "longest_chain", "top_teachers", "country_share_by_decade"]}

    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)
    write_json("network.json", build_network(nodes, edges, prizes, tables))
    write_json("map.json", build_map(affiliations, people, prizes, tables))


if __name__ == "__main__":
    main()
