import unittest

from jt.values import Problem, grams, kg, percent, timestamp


class ValuesTests(unittest.TestCase):
    def test_exact_grams_and_limits(self):
        self.assertEqual(grams("0.001"), 1)
        self.assertEqual(grams("9.125"), 9125)
        self.assertEqual(kg(9125), "9.125")
        for invalid in ("-1", "1e2", "0.0001", "1,2", True, None, "9223372036854775.808"):
            with self.subTest(invalid=invalid), self.assertRaises(Problem):
                grams(invalid)
        with self.assertRaises(Problem):
            grams("0", positive=True)

    def test_ratio_rounding(self):
        self.assertEqual(percent(0, 0), "N/A")
        self.assertEqual(percent(0, 5), "0.00%")
        for n, d, oracle in [(3,4,"75.00%"), (1,4,"25.00%"), (2,3,"66.67%"), (80,90,"88.89%"),
                              (60,76,"78.95%"), (37,280,"13.21%"), (60,74,"81.08%"), (45,76,"59.21%")]:
            self.assertEqual(percent(n, d), oracle)

    def test_timestamp_requires_zone(self):
        self.assertEqual(timestamp("2026-02-01T00:00:00+07:00","cutoff").utcoffset().total_seconds(), 25200)
        with self.assertRaises(Problem):
            timestamp("2026-02-01T00:00:00","cutoff")
