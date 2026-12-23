import sys
import unittest
from datetime import date
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import main
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


class DeficiencyRiskTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        main.Base.metadata.create_all(self.engine)
        main.SessionFactory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.original = main.current_user
        main.current_user = lambda request: SimpleNamespace(id=1, email="user@example.com")

    def tearDown(self):
        main.current_user = self.original
        self.engine.dispose()

    def test_indian_catalog_includes_extended_micronutrients(self):
        recs = main.recommended_foods(None)
        sample = recs["All meals"][0]
        for key in ("folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium", "vitamin_c", "vitamin_b12"):
            self.assertIn(key, sample)
            self.assertIsNotNone(sample[key])
        self.assertIn("Vitamin B12", recs)
        self.assertIn("Folate", recs)
        self.assertIn("Zinc", recs)
        self.assertIn("Calcium", recs)

    def test_ten_nutrient_deficiency_risk_and_snapshots(self):
        today_str = date.today().isoformat()
        main.save_profile(
            main.ProfilePayload(
                name="Aarav", age=27, gender="Male", height=175, weight=70, diet="Vegan"
            ),
            None,
        )
        main.add_diary(
            main.DiaryPayload(
                meal_type="Lunch",
                food_name="Rajma chawal",
                calories=395,
                protein=16,
                carbs=67,
                fat=7,
                fiber=12,
                iron=4.0,
                vitamin_d=0.0,
                vitamin_c=5.0,
                vitamin_b12=0.0,
                folate=145.0,
                zinc=2.2,
                vitamin_a=16.0,
                vitamin_e=0.9,
                calcium=68.0,
                magnesium=96.0,
                entry_date=today_str,
            ),
            None,
        )
        main.add_assessment(
            main.AssessmentPayload(symptoms=["Fatigue or low energy", "Tingling or numbness"]),
            None,
        )

        summary = main.record_dietary_deficiency_risk(None, end_date=date.today())
        by_key = {item["nutrient"]: item for item in summary["results"]}
        self.assertEqual(len(by_key), 10)
        self.assertEqual(by_key["vitamin_b12"]["status"], "dietary_adequacy_estimate")
        self.assertEqual(by_key["vitamin_b12"]["risk_level"], "high")
        self.assertIn("Fatigue or low energy", by_key["vitamin_b12"]["matched_symptoms"])
        self.assertEqual(by_key["zinc"]["status"], "dietary_adequacy_estimate")
        self.assertEqual(by_key["calcium"]["status"], "dietary_adequacy_estimate")

        prog = main.progress(None)
        recorded_nutrients = {row["nutrient"] for row in prog["scores"]}
        self.assertIn("vitamin_b12", recorded_nutrients)
        self.assertIn("folate", recorded_nutrients)
        self.assertIn("zinc", recorded_nutrients)
        self.assertIn("calcium", recorded_nutrients)
        self.assertIn("magnesium", recorded_nutrients)

    def test_partial_day_entries_and_lab_range_adjustment(self):
        today_str = date.today().isoformat()
        main.save_profile(
            main.ProfilePayload(
                name="Meera", age=30, gender="Female", height=162, weight=58, diet="Vegetarian"
            ),
            None,
        )
        main.add_diary(
            main.DiaryPayload(
                meal_type="Lunch",
                food_name="Palak paneer with roti",
                calories=410,
                protein=19,
                carbs=36,
                fat=21,
                fiber=7,
                iron=4.1,
                folate=132.0,
                zinc=2.3,
                calcium=295.0,
                recorded_nutrients=["calories", "protein", "carbs", "fat", "fiber", "iron", "folate", "zinc", "calcium"],
                entry_date=today_str,
            ),
            None,
        )
        # Second entry on same day does not record folate or zinc.
        main.add_diary(
            main.DiaryPayload(
                meal_type="Snacks",
                food_name="Plain tea",
                calories=40,
                recorded_nutrients=["calories"],
                entry_date=today_str,
            ),
            None,
        )
        main.add_lab(
            main.LabPayload(
                marker="Zinc",
                value="55",
                unit="ug/dL",
                reference_range="70 - 120 ug/dL",
                result_date=today_str,
            ),
            None,
        )
        main.add_lab(
            main.LabPayload(
                marker="Calcium",
                value="9.4",
                unit="mg/dL",
                reference_range="8.5 - 10.5 mg/dL",
                result_date=today_str,
            ),
            None,
        )
        summary = main.get_dietary_deficiency_risk(None, end_date=date.today())
        by_key = {item["nutrient"]: item for item in summary["results"]}
        self.assertEqual(by_key["folate"]["days_recorded"], 1)
        self.assertEqual(by_key["folate"]["partial_days"], 1)
        self.assertEqual(by_key["zinc"]["risk_level"], "high")
        self.assertGreaterEqual(by_key["zinc"]["risk_score"], 0.80)
        self.assertEqual(by_key["calcium"]["risk_level"], "low")
        self.assertLessEqual(by_key["calcium"]["risk_score"], 0.28)

    def test_same_day_risk_snapshots_are_deduplicated(self):
        today_str = date.today().isoformat()
        main.save_profile(
            main.ProfilePayload(name="Rohan", age=25, gender="Male", height=172, weight=68, diet="Vegetarian"),
            None,
        )
        main.add_diary(
            main.DiaryPayload(
                meal_type="Breakfast",
                food_name="Vegetable poha",
                calories=250,
                protein=6,
                carbs=43,
                fat=7,
                fiber=4,
                iron=2.0,
                vitamin_b12=0.0,
                folate=32.0,
                zinc=0.9,
                calcium=28.0,
                recorded_nutrients=["calories", "protein", "carbs", "fat", "fiber", "iron", "vitamin_b12", "folate", "zinc", "calcium"],
                entry_date=today_str,
            ),
            None,
        )
        main.record_dietary_deficiency_risk(None, end_date=date.today())
        first_scores = main.progress(None)["scores"]
        first_count = len(first_scores)
        nutrients_saved = {item["nutrient"] for item in first_scores}
        self.assertIn("iron", nutrients_saved)
        self.assertIn("vitamin_b12", nutrients_saved)

        # Preserve ML snapshot score when one already exists today.
        with main.db_session() as session:
            main._upsert_risk_snapshot(session, 1, "vitamin_d", 0.112)
        main.record_dietary_deficiency_risk(None, end_date=date.today())
        second_scores = main.progress(None)["scores"]
        self.assertEqual(first_count + 1, len(second_scores))
        vit_d_scores = [item["score"] for item in second_scores if item["nutrient"] == "vitamin_d"]
        self.assertEqual(vit_d_scores, [0.112])

    def test_ml_and_dietary_screening_with_mixed_labs(self):
        today_str = date.today().isoformat()
        main.save_profile(
            main.ProfilePayload(
                name="Anurag", age=22, gender="Male", height=179, weight=64, activity="Active", diet="Non-vegetarian"
            ),
            None,
        )
        main.add_diary(
            main.DiaryPayload(
                meal_type="Lunch",
                food_name="Fish curry with rice",
                calories=1210,
                protein=68,
                carbs=140,
                fat=38,
                fiber=23,
                iron=6.5,
                vitamin_d=13.0,
                vitamin_b12=6.8,
                vitamin_c=234.0,
                folate=120.0,
                zinc=3.6,
                calcium=140.0,
                entry_date=today_str,
            ),
            None,
        )
        main.add_lab(
            main.LabPayload(
                marker="Serum iron", value="63.1", unit="µg/dL", reference_range="65 - 175 µg/dL", result_date=today_str
            ),
            None,
        )
        main.add_lab(
            main.LabPayload(
                marker="Vitamin B12", value="1570", unit="pg/mL", reference_range="200 - 900 pg/mL", result_date=today_str
            ),
            None,
        )

        ml_res = main.deficiency_predict(
            main.DeficiencyPredictionPayload(
                features={
                    "RIDAGEYR": 22, "RIAGENDR": 1, "BMXBMI": 19.97,
                    "AVG2D_KCAL": 1210, "AVG2D_PROTEIN": 68, "AVG2D_TFAT": 38,
                    "AVG2D_FIBE": 23, "AVG2D_VITD": 13, "AVG2D_VITC": 234,
                }
            ),
            None,
        )
        ml_by_key = {item["nutrient"]: item for item in ml_res["results"]}
        self.assertEqual(ml_by_key["vitamin_d"]["status"], "experimental_risk_estimate")
        self.assertEqual(ml_by_key["vitamin_c"]["status"], "experimental_risk_estimate")
        self.assertIsNotNone(ml_by_key["vitamin_d"]["risk_score"])
        self.assertIsNotNone(ml_by_key["vitamin_c"]["risk_score"])

        dietary = main.get_dietary_deficiency_risk(None, end_date=date.today())
        by_key = {item["nutrient"]: item for item in dietary["results"]}
        self.assertEqual(by_key["iron"]["risk_level"], "high")
        self.assertGreaterEqual(by_key["iron"]["risk_score"], 0.80)
        self.assertEqual(by_key["vitamin_b12"]["risk_level"], "low")
        self.assertEqual(by_key["calcium"]["risk_level"], "high")

        cbc_res = main.iron_cbc_predict(
            main.IronPredictionPayload(
                age=28, cohort_confirmed=True, crp_mg_l=1.2, bmi=22.0,
                iron_mg=8.5, vitamin_c_mg=60.0, protein_g=55.0, energy_kcal=1800.0,
                hemoglobin_g_dl=11.8, mcv_fl=78.0, mch_pg=25.0, rdw_pct=15.2,
            ),
            None,
        )
        self.assertEqual(cbc_res["status"], "experimental_risk_estimate")
        self.assertIn("risk_score", cbc_res)


if __name__ == "__main__":
    unittest.main()
