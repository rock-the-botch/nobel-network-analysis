"""図と分析に使う人物と師弟の範囲を決める。

範囲:
  - 物理学・化学・生理学・医学・経済学の受賞者
    （平和賞・文学賞は受賞者どうしの師弟がほとんどないので外す）
  - 受賞していないが、上の受賞者2人以上と直接の師弟関係がある人（橋渡し役）
  - その人たちのあいだの師弟関係
"""
import pandas as pd

from config import PROCESSED_DIR, TARGET_CATEGORIES

MIN_LAUREATE_LINKS_FOR_BRIDGE = 2


def main():
    people = pd.read_csv(PROCESSED_DIR / "people.csv")
    prizes = pd.read_csv(PROCESSED_DIR / "prizes.csv")
    mentorships = pd.read_csv(PROCESSED_DIR / "mentorships.csv")

    laureates = set(prizes.loc[prizes["category"].isin(TARGET_CATEGORIES), "qid"])
    all_laureates = set(people.loc[people["is_laureate"], "qid"])

    # 師弟の両方向を「本人 → 相手」の形に並べ直し、受賞者でない人が何人の受賞者とつながるか数える
    pairs = pd.concat([
        mentorships.rename(columns={"teacher_qid": "self", "student_qid": "other"}),
        mentorships.rename(columns={"student_qid": "self", "teacher_qid": "other"}),
    ])
    non_laureate_links = pairs[~pairs["self"].isin(all_laureates) & pairs["other"].isin(laureates)]
    link_counts = non_laureate_links.groupby("self")["other"].nunique()
    bridges = set(link_counts[link_counts >= MIN_LAUREATE_LINKS_FOR_BRIDGE].index)

    members = laureates | bridges
    edges = mentorships[mentorships["teacher_qid"].isin(members) & mentorships["student_qid"].isin(members)]
    connected = set(edges["teacher_qid"]) | set(edges["student_qid"])

    nodes = people[people["qid"].isin(connected)].copy()
    nodes["role"] = nodes["qid"].map(lambda q: "laureate" if q in laureates else "bridge")
    nodes["laureate_links"] = nodes["qid"].map(link_counts).astype("Int64")

    nodes.to_csv(PROCESSED_DIR / "network_nodes.csv", index=False, encoding="utf-8")
    edges.to_csv(PROCESSED_DIR / "network_edges.csv", index=False, encoding="utf-8")
    print(f"network_nodes.csv: {len(nodes):,} rows "
          f"(laureates {sum(nodes['role'] == 'laureate')}, bridges {sum(nodes['role'] == 'bridge')})")
    print(f"network_edges.csv: {len(edges):,} rows")


if __name__ == "__main__":
    main()
