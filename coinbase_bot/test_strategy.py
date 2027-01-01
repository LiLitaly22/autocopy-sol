import unittest
from app import ema, rsi

class StrategyIndicatorTests(unittest.TestCase):
    def test_ema_returns_one_value_per_input(self):
        values=[10.0,11.0,12.0,11.0,13.0]
        self.assertEqual(len(ema(values,3)),len(values))
        self.assertAlmostEqual(ema(values,3)[0],10.0)

    def test_rsi_is_100_for_only_gains(self):
        self.assertEqual(rsi([float(x) for x in range(1,20)]),100.0)

    def test_rsi_stays_between_zero_and_one_hundred(self):
        value=rsi([10,11,10,12,9,13,10,14,11,15,12,16,13,17,14,18,15,19,16,20])
        self.assertGreaterEqual(value,0.0)
        self.assertLessEqual(value,100.0)

if __name__=="__main__":
    unittest.main()
