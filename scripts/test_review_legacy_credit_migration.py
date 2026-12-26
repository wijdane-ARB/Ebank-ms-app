"""Pure fictional migration safety unit tests. No Docker or database calls."""
import unittest
from decimal import Decimal
from review_legacy_credit_migration import literal, make_plan
from prepare_keycloak_port_cutover import prepare


class MigrationSafety(unittest.TestCase):
    def setUp(self):
        self.map = {
            "old-owner": (
                {"role": "CLIENT", "customerId": 1},
                {"role": "CLIENT", "customerId": 7, "ownerKey":"new-owner"},
            ),
            "old-advisor": (
                {"role":"CONSEILLER"}, {"role":"CONSEILLER"},
            ),
        }
        self.row = {
            "id":1, "advisor_id":"old-advisor", "amount":Decimal("123456789012.34"),
            "channel":"ANGULAR", "customer_id":1, "decided_at":"2026-01-01T00:00:00+00:00",
            "decision_reason":"Validated", "duration_months":12, "intent_key":"x",
            "owner_key":"old-owner", "reference":"FICTIONAL-TEST-REF",
            "status":"ACCEPTED", "submitted_at":"2026-01-01T00:00:00+00:00",
        }

    def test_decimal_and_quote(self):
        self.assertEqual(literal(Decimal("123456789012.34")), "'123456789012.34'")
        self.assertEqual(literal("l'avis"), "'l''avis'")
        with self.assertRaises(ValueError): literal(Decimal("NaN"))
        with self.assertRaises(ValueError): literal(1.2)

    def test_identity_mapping_preserves_history(self):
        got=make_plan([self.row],[],self.map)[0]
        self.assertEqual(got["owner_key"],"new-owner")
        self.assertEqual(got["customer_id"],7)
        self.assertEqual(got["advisor_id"],self.row["advisor_id"])
        for k in self.row:
            if k not in ("owner_key","customer_id"):
                self.assertEqual(got[k],self.row[k])

    def test_reference_collision(self):
        with self.assertRaisesRegex(ValueError,"Reference collision"):
            make_plan([self.row],[self.row],self.map)

    def test_projected_idempotency_collision(self):
        collision=dict(self.row,reference="OTHER-REF",owner_key="new-owner")
        with self.assertRaisesRegex(ValueError,"idempotency-key collision"):
            make_plan([self.row],[collision],self.map)

    def test_unknown_owner_and_wrong_customer(self):
        with self.assertRaisesRegex(ValueError,"Unverified legacy credit owner"):
            make_plan([dict(self.row,owner_key="unknown")],[],self.map)
        with self.assertRaisesRegex(ValueError,"Old customer ID mismatch"):
            make_plan([dict(self.row,customer_id=2)],[],self.map)

    def test_keycloak_cutover_restricts_changes(self):
        original={"clientId":"ebank-angular","publicClient":True,"redirectUris":[
            "http://localhost:14300/","http://localhost:14300/silent-check-sso.html"],
            "webOrigins":["http://localhost:14300"],"attributes":{
            "post.logout.redirect.uris":"http://localhost:14300/","pkce.code.challenge.method":"S256"}}
        updated=prepare(original)
        self.assertEqual(updated["webOrigins"],["http://localhost:4200"])
        self.assertEqual(updated["attributes"]["pkce.code.challenge.method"],"S256")
        self.assertEqual(original["webOrigins"],["http://localhost:14300"])
        with self.assertRaises(ValueError):
            prepare(dict(original,redirectUris=["*"]))


if __name__ == "__main__":
    unittest.main()
