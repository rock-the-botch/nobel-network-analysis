"""ノーベル財団の公式API（CC0）から全受賞者を取得し、そのまま保存する。"""
import json

import requests

from config import RAW_DIR, USER_AGENT

API_URL = "https://api.nobelprize.org/2.1/laureates"
PAGE_SIZE = 500


def fetch_all_laureates():
    laureates = []
    offset = 0
    while True:
        res = requests.get(
            API_URL,
            params={"offset": offset, "limit": PAGE_SIZE},
            headers={"User-Agent": USER_AGENT},
            timeout=60,
        )
        res.raise_for_status()
        body = res.json()
        laureates.extend(body["laureates"])
        offset += PAGE_SIZE
        if offset >= body["meta"]["count"]:
            return laureates


def main():
    laureates = fetch_all_laureates()
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    out = RAW_DIR / "nobel_laureates.json"
    out.write_text(json.dumps(laureates, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(laureates)} laureates -> {out}")


if __name__ == "__main__":
    main()
