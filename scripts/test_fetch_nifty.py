import unittest
from datetime import datetime

from fetch_nifty import IST, merge

EVENING = datetime(2025, 3, 5, 18, 0, tzinfo=IST)
CLOSES = [("2025-03-03", 100.0), ("2025-03-04", 102.0), ("2025-03-05", 101.0)]


class Merge(unittest.TestCase):
    def test_moves(self):
        self.assertEqual(merge([], CLOSES, EVENING), [["2025-03-04", 2.0], ["2025-03-05", -0.98]])

    def test_skips_unfinished_session(self):
        self.assertEqual(merge([], CLOSES, EVENING.replace(hour=13))[-1][0], "2025-03-04")

    def test_never_rewrites_history(self):
        old = [["2025-03-04", 9.9]]
        self.assertEqual(merge(old, CLOSES, EVENING), [["2025-03-04", 9.9], ["2025-03-05", -0.98]])

    def test_refuses_hidden_gap(self):
        with self.assertRaises(ValueError):
            merge([["2025-02-20", 1.0]], CLOSES, EVENING)

    def test_refuses_implausible_move(self):
        with self.assertRaises(ValueError):
            merge([], [("2025-03-03", 100.0), ("2025-03-04", 10.0)], EVENING)


if __name__ == "__main__":
    unittest.main()
