"""Save the latest annual figures of a few US companies from SEC EDGAR to data/companies.json.

SEC filings are public information. The SEC asks automated clients to name a contact.
"""
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

AGENT = "finance-simulation-lab Kathir1507@users.noreply.github.com"
OUT = Path(__file__).resolve().parent.parent / "data" / "companies.json"
COMPANIES = [
    ("YETI", 1670592, "YETI", "Coolers and drinkware"),
    ("CHD", 313927, "Church & Dwight", "Household and personal care brands"),
    ("TXRH", 1289460, "Texas Roadhouse", "Restaurants"),
    ("DECK", 910521, "Deckers", "Footwear, including Hoka and UGG"),
    ("WSM", 719955, "Williams-Sonoma", "Home furnishings"),
    ("ULTA", 1403568, "Ulta Beauty", "Beauty retail"),
    ("HSY", 47111, "Hershey", "Confectionery"),
]
# Companies tag the same line differently. The first tag with a value for the year wins.
FLOWS = {
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet"],
    "operatingIncome": ["OperatingIncomeLoss"],
    "da": ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "operatingCash": ["NetCashProvidedByUsedInOperatingActivities"],
}
CASH = ["CashAndCashEquivalentsAtCarryingValue"]


def values(facts, tag):
    return facts.get("facts", {}).get("us-gaap", {}).get(tag, {}).get("units", {}).get("USD", [])


def is_year(v):
    return v.get("form") == "10-K" and "start" in v and 350 <= (date.fromisoformat(v["end"]) - date.fromisoformat(v["start"])).days <= 380


def at(facts, tags, end, flow):
    for tag in tags:
        hits = [v for v in values(facts, tag) if v["end"] == end and v.get("form") == "10-K" and (is_year(v) if flow else "start" not in v)]
        if hits:
            return max(hits, key=lambda v: v["filed"])["val"]
    return None


def extract(facts):
    """Latest full-year figures in $m, or ValueError when they are missing or do not hang together."""
    years = [v for v in values(facts, "OperatingIncomeLoss") if is_year(v)]
    if not years:
        raise ValueError("no annual operating income")
    end = max(v["end"] for v in years)
    raw = {k: at(facts, tags, end, True) for k, tags in FLOWS.items()}
    raw["cash"] = at(facts, CASH, end, False)
    missing = [k for k, v in raw.items() if v is None]
    if missing:
        raise ValueError(f"missing {missing} for {end}")
    total = at(facts, ["LongTermDebt"], end, False)
    parts = [at(facts, [t], end, False) for t in ("LongTermDebtNoncurrent", "LongTermDebtCurrent")]
    long_term = total if total is not None else sum(p or 0 for p in parts) if any(p is not None for p in parts) else None
    short = at(facts, ["ShortTermBorrowings", "CommercialPaper"], end, False)
    row = {k: round(v / 1e6, 1) for k, v in raw.items()}
    row["debt"] = round(((long_term or 0) + (short or 0)) / 1e6, 1)
    row["debtReported"] = long_term is not None or short is not None
    row["ebitda"] = round((raw["operatingIncome"] + raw["da"]) / 1e6, 1)
    row["fcf"] = round((raw["operatingCash"] - raw["capex"]) / 1e6, 1)
    row["yearEnd"] = end
    row["filed"] = min(v["filed"] for v in years if v["end"] == end)
    # Large write-downs make EBITDA meaningless. Cash flow far from EBITDA is the tell.
    if row["ebitda"] <= 0 or row["fcf"] <= 0:
        raise ValueError("EBITDA or free cash flow is not positive")
    ratio = row["operatingCash"] / row["ebitda"]
    if not 0.5 <= ratio <= 1.35:
        raise ValueError(f"operating cash is {ratio:.2f}x EBITDA, so EBITDA is probably distorted")
    if row["capex"] / row["ebitda"] > 0.7:
        raise ValueError("capex takes nearly all of EBITDA")
    return row


def body(res):
    data = res.read()
    return gzip.decompress(data) if res.headers.get("Content-Encoding") == "gzip" else data


def download(cik):
    # Headers as documented at https://www.sec.gov/os/accessing-edgar-data
    req = urllib.request.Request(
        f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",
        headers={"User-Agent": AGENT, "Accept-Encoding": "gzip"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(body(res))
    except urllib.error.HTTPError as err:
        reason = re.sub(r"<(style|script).*?</\1>|<[^>]+>|\s+", " ", body(err).decode("utf-8", "replace"), flags=re.S)
        raise OSError(f"HTTP {err.code}: {' '.join(reason.split())[:500]}") from err


def main():
    old = {c["ticker"]: c for c in json.loads(OUT.read_text())["companies"]} if OUT.exists() else {}
    rows, failed = [], 0
    for ticker, cik, name, what in COMPANIES:
        try:
            row = {"ticker": ticker, "cik": cik, "name": name, "what": what, **extract(download(cik))}
            print(ticker, row)
            rows.append(row)
        except (OSError, ValueError, KeyError) as err:
            failed += 1
            print(f"{ticker}: {err}. {'Keeping the last saved figures.' if ticker in old else 'Left out.'}")
            if ticker in old:
                rows.append(old[ticker])
        time.sleep(0.5)
    if failed == len(COMPANIES):
        sys.exit("Every company failed. Keeping the existing file.")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps({"source": "SEC EDGAR", "unit": "USD millions", "companies": rows}, indent=1) + "\n")


if __name__ == "__main__":
    main()
