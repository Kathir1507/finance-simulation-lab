"""Append new Nifty 50 daily moves to data/nifty.json.

Only percentage moves are stored, never index levels. Existing days are never
changed, so a scenario number keeps pointing at the same week as history grows.
"""
import json
import sys
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

START = "2010-01-01"
OUT = Path(__file__).resolve().parent.parent / "data" / "nifty.json"
IST = ZoneInfo("Asia/Kolkata")


def merge(old, closes, now):
    """old: [[date, move%]]; closes: [(date, close)] in order. Returns the merged days."""
    # Yahoo shows a part-finished bar during the session. Skip today until well after the close.
    last_ok = now.date() if now.time() >= time(16, 30) else now.date() - timedelta(days=1)
    closes = [(d, c) for d, c in closes if c == c and c > 0 and d <= last_ok.isoformat()]
    moves = [[d, round((c / p - 1) * 100, 3)] for (_, p), (d, c) in zip(closes, closes[1:])]
    if any(a[0] >= b[0] for a, b in zip(moves, moves[1:])):
        raise ValueError("dates are not in order")
    bad = [m for m in moves if abs(m[1]) > 20]
    if bad:
        raise ValueError(f"implausible moves: {bad[:3]}")
    last = old[-1][0] if old else ""
    # A new move must be measured from the last stored day, or a gap would be hidden.
    if last and not any(d == last for d, _ in closes):
        raise ValueError(f"last stored day {last} is missing from the download")
    return old + [m for m in moves if m[0] > last]


def main():
    import yfinance as yf

    old = json.loads(OUT.read_text())["days"] if OUT.exists() else []
    start = (datetime.fromisoformat(old[-1][0]) - timedelta(days=10)).date().isoformat() if old else START
    frame = yf.Ticker("^NSEI").history(start=start, auto_adjust=False)
    if frame.empty:
        sys.exit("Yahoo returned no data. Keeping the existing file.")
    closes = [(ts.date().isoformat(), float(c)) for ts, c in frame["Close"].items()]
    days = merge(old, closes, datetime.now(IST))
    if len(days) < 1000:
        sys.exit(f"Only {len(days)} days of history, expected thousands. Not saving.")
    if days == old:
        print("No new days.")
        return
    OUT.parent.mkdir(exist_ok=True)
    rows = ",\n".join(json.dumps(d) for d in days)
    OUT.write_text(f'{{"index": "Nifty 50", "unit": "daily close-to-close move, percent", "days": [\n{rows}\n]}}\n')
    print(f"Saved {len(days)} days, {days[0][0]} to {days[-1][0]} ({len(days) - len(old)} new).")


if __name__ == "__main__":
    main()
