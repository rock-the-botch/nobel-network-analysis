"""取得したJSONを、分析しやすい4つのCSVに整える。

  people.csv       人物1人1行（受賞者と、受賞者の師または弟子）
  prizes.csv       受賞1件1行（2回受賞した人は2行）
  affiliations.csv 受賞時の所属機関1件1行（緯度経度つき。地図に使う）
  mentorships.csv  師弟1組1行（向きは 師 → 弟子 にそろえる）

団体の受賞者（赤十字など）は師弟関係を持たないので除く。
"""
import json
from collections import defaultdict

import pandas as pd

from config import PROCESSED_DIR, RAW_DIR

CATEGORY_JA = {
    "Physics": "物理学",
    "Chemistry": "化学",
    "Physiology or Medicine": "生理学・医学",
    "Literature": "文学",
    "Peace": "平和",
    "Economic Sciences": "経済学",
}

# Wikidataの師弟プロパティ。「主語が弟子」か「主語が師」かで向きが逆になる。
SUBJECT_IS_STUDENT = {"P184": "doctoral", "P1066": "other"}
SUBJECT_IS_TEACHER = {"P185": "doctoral", "P802": "other"}


def load_json(name):
    return json.loads((RAW_DIR / name).read_text(encoding="utf-8"))


def en(field):
    """APIの多言語フィールド {"en": ..., "se": ...} から英語を取り出す。"""
    return (field or {}).get("en")


def place_columns(place, prefix):
    city = (place or {}).get("cityNow", {})
    country = (place or {}).get("countryNow", {})
    return {
        f"{prefix}_city": en(city),
        f"{prefix}_country": en(country),
        f"{prefix}_lat": float(city["latitude"]) if city.get("latitude") else None,
        f"{prefix}_lon": float(city["longitude"]) if city.get("longitude") else None,
    }


def build_laureate_tables(laureates):
    people, prizes, affiliations = [], [], []
    for x in laureates:
        if "knownName" not in x:  # 団体
            continue
        qid = x["wikidata"]["id"]
        birth = x.get("birth", {})
        people.append({
            "qid": qid,
            "nobel_id": x["id"],
            "name_en": en(x["knownName"]),
            "gender": x.get("gender"),
            "birth_year": birth.get("year"),
            "death_year": x.get("death", {}).get("year"),
            **place_columns(birth.get("place"), "birth"),
        })
        for p in x["nobelPrizes"]:
            category = en(p["category"])
            prize_key = {"qid": qid, "award_year": int(p["awardYear"]), "category": category}
            prizes.append({
                **prize_key,
                "category_ja": CATEGORY_JA[category],
                "prize_status": p.get("prizeStatus"),
                "portion": p.get("portion"),
                "motivation": en(p.get("motivation")),
            })
            for a in p.get("affiliations", []):
                affiliations.append({**prize_key, "name": en(a.get("nameNow")) or en(a.get("name")),
                                     **place_columns(a, "aff")})
    return pd.DataFrame(people), pd.DataFrame(prizes), pd.DataFrame(affiliations)


def build_mentorships(claims):
    """同じ師弟が両側のページに書かれていても1行にまとめる。博士課程の記述が1つでもあれば doctoral。"""
    evidence = defaultdict(set)
    for c in claims:
        prop, subject, obj = c["property"], c["subject"], c["object"]
        if prop in SUBJECT_IS_STUDENT:
            teacher, student = obj, subject
        else:
            teacher, student = subject, obj
        if teacher != student:
            evidence[(teacher, student)].add(prop)

    # 「AがBの師」と「BがAの師」が両方書かれている矛盾は、記述の多い向きだけ残す（同数なら両方捨てる）
    for teacher, student in list(evidence):
        if (student, teacher) not in evidence or (teacher, student) not in evidence:
            continue
        forward, backward = len(evidence[(teacher, student)]), len(evidence[(student, teacher)])
        if forward <= backward:
            del evidence[(teacher, student)]
        if backward <= forward:
            del evidence[(student, teacher)]

    rows = []
    for (teacher, student), props in evidence.items():
        is_doctoral = any(p in ("P184", "P185") for p in props)
        rows.append({
            "teacher_qid": teacher,
            "student_qid": student,
            "kind": "doctoral" if is_doctoral else "other",
            "evidence": ";".join(sorted(props)),
        })
    return pd.DataFrame(rows).sort_values(["teacher_qid", "student_qid"], ignore_index=True)


def main():
    laureates = load_json("nobel_laureates.json")
    claims = load_json("wikidata_mentor_claims.json")["claims"]
    labels = load_json("wikidata_labels.json")["labels"]

    laureate_people, prizes, affiliations = build_laureate_tables(laureates)
    mentorships = build_mentorships(claims)

    # 受賞者でない師・弟子も人物表に加える
    qids = set(laureate_people["qid"]) | set(mentorships["teacher_qid"]) | set(mentorships["student_qid"])
    people = pd.DataFrame({"qid": sorted(qids)}).merge(laureate_people, on="qid", how="left")
    people["is_laureate"] = people["nobel_id"].notna()
    people["name_ja"] = people["qid"].map(lambda q: labels.get(q, {}).get("ja"))
    people["name_en"] = people["name_en"].fillna(people["qid"].map(lambda q: labels.get(q, {}).get("en")))
    first_prize = prizes.groupby("qid")["award_year"].min()
    people["first_award_year"] = people["qid"].map(first_prize).astype("Int64")
    lead_cols = ["qid", "name_ja", "name_en", "is_laureate", "first_award_year"]
    people = people[lead_cols + [c for c in people.columns if c not in lead_cols]]

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    for name, df in [("people", people), ("prizes", prizes),
                     ("affiliations", affiliations), ("mentorships", mentorships)]:
        df.to_csv(PROCESSED_DIR / f"{name}.csv", index=False, encoding="utf-8")
        print(f"{name}.csv: {len(df):,} rows")


if __name__ == "__main__":
    main()
