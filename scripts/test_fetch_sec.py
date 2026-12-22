import copy
import unittest

from fetch_sec import extract


def flow(val, end="2025-12-31", start="2025-01-01", form="10-K"):
    return {"val": val * 1e6, "start": start, "end": end, "filed": "2026-02-20", "form": form}


def point(val, end="2025-12-31"):
    return {"val": val * 1e6, "end": end, "filed": "2026-02-20", "form": "10-K"}


def facts(**tags):
    return {"facts": {"us-gaap": {k: {"units": {"USD": v}} for k, v in tags.items()}}}


GOOD = facts(
    Revenues=[flow(1000)], OperatingIncomeLoss=[flow(90, "2024-12-31", "2024-01-01"), flow(150), flow(60, start="2025-10-01")],
    DepreciationDepletionAndAmortization=[flow(50)], PaymentsToAcquirePropertyPlantAndEquipment=[flow(40)],
    NetCashProvidedByUsedInOperatingActivities=[flow(170)], CashAndCashEquivalentsAtCarryingValue=[point(30)],
    LongTermDebtNoncurrent=[point(200)], LongTermDebtCurrent=[point(10)],
)


class Extract(unittest.TestCase):
    def test_latest_full_year(self):
        row = extract(GOOD)
        self.assertEqual((row["ebitda"], row["fcf"], row["debt"], row["yearEnd"]), (200, 130, 210, "2025-12-31"))

    def test_missing_line_is_not_zero(self):
        bad = copy.deepcopy(GOOD)
        del bad["facts"]["us-gaap"]["PaymentsToAcquirePropertyPlantAndEquipment"]
        with self.assertRaises(ValueError):
            extract(bad)

    def test_rejects_ebitda_distorted_by_write_down(self):
        bad = copy.deepcopy(GOOD)
        bad["facts"]["us-gaap"]["OperatingIncomeLoss"]["units"]["USD"][1]["val"] = 10e6
        with self.assertRaisesRegex(ValueError, "distorted"):
            extract(bad)


if __name__ == "__main__":
    unittest.main()
