"""分析の集計表を output/tables/ に書き出す。

  A 師弟の系譜（相関図で見せる話）
    lineage_summary.csv   主な数字（師も受賞者の割合、最大の系譜の大きさ など）
    longest_chain.csv     受賞者が最も多く続く系譜
    top_teachers.csv      受賞者の弟子が多い先生
  B 受賞地の移り変わり（地図で見せる話）
    country_share_by_decade.csv  受賞時の所属機関の国の割合（10年ごと）
"""
import networkx as nx
import pandas as pd

from config import OUTPUT_DIR, PROCESSED_DIR, TARGET_CATEGORIES

TABLE_DIR = OUTPUT_DIR / "tables"
MAJOR_COUNTRIES = ["USA", "United Kingdom", "Germany", "France", "Switzerland", "Sweden", "Japan"]


def display_name(people):
    return people.set_index("qid").apply(
        lambda r: r["name_ja"] if pd.notna(r["name_ja"]) else r["name_en"], axis=1)


def chain_with_most_laureates(graph, laureates):
    """師から弟子へたどる道のうち、受賞者を最も多く通る道を返す（受賞していない人も通ってよい）。"""
    best = {}
    for node in nx.topological_sort(graph):
        preds = list(graph.predecessors(node))
        prev = max(preds, key=lambda p: best[p][0]) if preds else None
        count = (best[prev][0] if prev else 0) + (node in laureates)
        best[node] = (count, prev)
    node = max(best, key=lambda n: best[n][0])
    chain = []
    while node is not None:
        chain.append(node)
        node = best[node][1]
    return chain[::-1]


def analyze_lineage(nodes, edges, prizes, names):
    laureates = set(nodes.loc[nodes["role"] == "laureate", "qid"])
    first_award = prizes.groupby("qid")["award_year"].min()
    graph = nx.DiGraph(list(zip(edges["teacher_qid"], edges["student_qid"])))
    largest = max(nx.connected_components(graph.to_undirected()), key=len)

    both = edges[edges["teacher_qid"].isin(laureates) & edges["student_qid"].isin(laureates)]
    gap = both["student_qid"].map(first_award) - both["teacher_qid"].map(first_award)
    with_laureate_teacher = both["student_qid"].nunique()
    in_largest = len(largest & laureates)

    summary = pd.DataFrame([
        ("laureates", len(laureates), "対象の受賞者（物理・化学・医学・経済）"),
        ("laureates_with_laureate_teacher", with_laureate_teacher, "師も受賞者である受賞者"),
        ("share_with_laureate_teacher", round(with_laureate_teacher / len(laureates), 3), "その割合"),
        ("largest_lineage_people", len(largest), "最大の系譜の人数（橋渡し役を含む）"),
        ("largest_lineage_laureates", in_largest, "最大の系譜に入る受賞者"),
        ("share_in_largest_lineage", round(in_largest / len(laureates), 3), "その割合"),
        ("laureate_pairs", len(both), "受賞者どうしの師弟の組数"),
        ("same_year_pairs", int((gap == 0).sum()), "師と弟子が同じ年に受賞した組数"),
        ("median_award_gap_years", float(gap.median()), "弟子の受賞は師の何年後か（中央値）"),
    ], columns=["metric", "value", "description"], dtype=object)  # 整数が 415.0 にならないように

    chain = chain_with_most_laureates(graph, laureates)
    longest = pd.DataFrame({
        "generation": range(1, len(chain) + 1),
        "qid": chain,
        "name": [names[q] for q in chain],
        "is_laureate": [q in laureates for q in chain],
        "first_award_year": [first_award.get(q) for q in chain],
    })

    laureate_students = edges[edges["student_qid"].isin(laureates)]
    top = (laureate_students.groupby("teacher_qid")
           .agg(laureate_students=("student_qid", "nunique"),
                doctoral_students=("kind", lambda k: (k == "doctoral").sum()),
                students=("student_qid", lambda s: "、".join(names[q] for q in s)))
           .reset_index()
           .sort_values(["laureate_students", "doctoral_students"], ascending=False))
    top.insert(1, "name", top["teacher_qid"].map(names))
    top.insert(2, "is_laureate", top["teacher_qid"].isin(laureates))
    return summary, longest, top[top["laureate_students"] >= 3]


def analyze_geography(affiliations):
    """1回の受賞につき、国が分かる所属機関のうち最初に書かれたもので数える。"""
    first = affiliations.dropna(subset=["aff_country"]).drop_duplicates(["qid", "award_year", "category"])
    first["decade"] = first["award_year"] // 10 * 10
    first["country"] = first["aff_country"].where(first["aff_country"].isin(MAJOR_COUNTRIES), "Other")
    share = pd.crosstab(first["decade"], first["country"], normalize="index")
    counts = first.groupby("decade").size().rename("prizes")
    return share[MAJOR_COUNTRIES + ["Other"]].round(3).join(counts).reset_index()


def main():
    people = pd.read_csv(PROCESSED_DIR / "people.csv")
    prizes = pd.read_csv(PROCESSED_DIR / "prizes.csv")
    prizes = prizes[prizes["category"].isin(TARGET_CATEGORIES)]
    affiliations = pd.read_csv(PROCESSED_DIR / "affiliations.csv")
    affiliations = affiliations[affiliations["category"].isin(TARGET_CATEGORIES)]
    nodes = pd.read_csv(PROCESSED_DIR / "network_nodes.csv")
    edges = pd.read_csv(PROCESSED_DIR / "network_edges.csv")

    summary, longest, top = analyze_lineage(nodes, edges, prizes, display_name(people))
    tables = {
        "lineage_summary": summary,
        "longest_chain": longest,
        "top_teachers": top,
        "country_share_by_decade": analyze_geography(affiliations),
    }
    TABLE_DIR.mkdir(parents=True, exist_ok=True)
    for name, df in tables.items():
        df.to_csv(TABLE_DIR / f"{name}.csv", index=False, encoding="utf-8")
        print(f"{name}.csv: {len(df)} rows")


if __name__ == "__main__":
    main()
