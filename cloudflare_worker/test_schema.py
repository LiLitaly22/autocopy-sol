import pathlib
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).parent
SCHEMA = ROOT / "schema.sql"
WORKER = ROOT / "src" / "index.js"


class CloudflarePaperLedgerTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript(SCHEMA.read_text())

    def tearDown(self):
        self.db.close()

    def test_schema_creates_all_required_tables(self):
        names = {
            row[0]
            for row in self.db.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        self.assertTrue({"wallet", "positions", "trades", "runs"}.issubset(names))

    def test_starts_with_one_thousand_paper_dollars(self):
        row = self.db.execute("SELECT cash FROM wallet WHERE id=1").fetchone()
        self.assertEqual(row[0], 1000)

    def test_seeds_the_three_configured_products(self):
        products = {
            row[0] for row in self.db.execute("SELECT product FROM positions")
        }
        self.assertEqual(products, {"SOL-USD", "ETH-USD", "XRP-USD"})

    def test_schema_is_safe_to_apply_twice(self):
        self.db.executescript(SCHEMA.read_text())
        count = self.db.execute("SELECT COUNT(*) FROM wallet").fetchone()[0]
        self.assertEqual(count, 1)

    def test_worker_contains_no_live_order_enablement(self):
        source = WORKER.read_text()
        self.assertIn('live_trading_enabled: false', source)
        self.assertNotIn('live_trading_enabled: true', source)
        self.assertNotIn('/orders', source)


if __name__ == "__main__":
    unittest.main()
