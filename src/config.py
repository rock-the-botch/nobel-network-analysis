from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PROCESSED_DIR = ROOT / "data" / "processed"
OUTPUT_DIR = ROOT / "output"

# Wikidata は User-Agent の明記を求めている
USER_AGENT = "nobel-lineage-portfolio/0.1 (data analysis portfolio)"

# 分析の対象にする賞（平和賞・文学賞は受賞者どうしの師弟がほとんどないので外す）
TARGET_CATEGORIES = ["Physics", "Chemistry", "Physiology or Medicine", "Economic Sciences"]
