import sys
import unittest
from unittest.mock import patch
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import main
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


class ProgressTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        main.Base.metadata.create_all(self.engine)
        main.SessionFactory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.original = main.current_user
        main.current_user = lambda request: SimpleNamespace(id=1)
        self.days = [{"date": (date.today() - timedelta(days=6-i)).isoformat(), "meals": []} for i in range(7)]

    def tearDown(self):
        main.current_user = self.original
        self.engine.dispose()

    def test_plan_and_checkin_are_account_scoped(self):
        plan = main.save_plan(main.PlanPayload(days=self.days), None)
        main.plan_checkin(plan["id"], main.CheckinPayload(day=date.today(), followed=True), None)
        self.assertTrue(main.latest_plan(None)["checkins"][date.today().isoformat()])
        main.current_user = lambda request: SimpleNamespace(id=2)
        self.assertIsNone(main.latest_plan(None))
        with self.assertRaises(main.HTTPException) as exc:
            main.plan_checkin(plan["id"], main.CheckinPayload(day=date.today(), followed=True), None)
        self.assertEqual(exc.exception.status_code, 404)

    def test_rejects_nonconsecutive_plan(self):
        self.days[1]["date"] = self.days[0]["date"]
        with self.assertRaises(main.HTTPException):
            main.save_plan(main.PlanPayload(days=self.days), None)

    def test_recipe_search_maps_preparation_and_ingredients(self):
        response = SimpleNamespace(raise_for_status=lambda: None, json=lambda: {"meals": [{"idMeal":"1", "strMeal":"Dal", "strIngredient1":"lentils", "strMeasure1":"1 cup", "strInstructions":"Cook lentils."}]})
        with patch.object(main.httpx, "get", return_value=response):
            recipe = main.search_recipes(None, "dal")["recipes"][0]
        self.assertEqual(recipe["ingredients"][0]["name"], "lentils")
        self.assertEqual(recipe["instructions"], "Cook lentils.")

    def test_checkin_rejects_outside_plan(self):
        plan = main.save_plan(main.PlanPayload(days=self.days), None)
        with self.assertRaises(main.HTTPException):
            main.plan_checkin(plan["id"], main.CheckinPayload(day=date.today()-timedelta(days=8), followed=True), None)


if __name__ == "__main__":
    unittest.main()
