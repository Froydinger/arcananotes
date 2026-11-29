import unittest
from pathlib import Path

FUNCTION = Path(__file__).parent / "create-donation-checkout" / "index.ts"
CHECKOUT = Path(__file__).parent.parent.parent / "src" / "components" / "SupportCheckout.tsx"
SUPPORT_PAGE = Path(__file__).parent.parent.parent / "src" / "pages" / "SupportPage.tsx"


class DonationPricingTest(unittest.TestCase):
    def test_server_owns_the_amount_rules(self):
        source = FUNCTION.read_text()
        for preset in ("3", "5", "10", "25"):
            self.assertIn(f'"{preset}":', source)
        self.assertIn("DONATION_PRESETS_IN_CENTS[preset]", source)
        self.assertIn("MIN_DONATION_CENTS = 100", source)
        self.assertIn("MAX_DONATION_CENTS = 100000", source)
        self.assertIn("typed < MIN_DONATION_CENTS || typed > MAX_DONATION_CENTS", source)

    def test_donor_can_choose_their_own_amount(self):
        checkout = CHECKOUT.read_text()
        page = SUPPORT_PAGE.read_text()
        self.assertIn("amountInCents: Math.round(amountDollars * 100)", checkout)
        self.assertIn("Or enter your own amount", page)


if __name__ == "__main__":
    unittest.main()
