from io import BytesIO
from pathlib import Path
import sys
import unittest

from PIL import Image, ImageDraw, ImageFont
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import main


def _sample_report_image() -> Image.Image:
    img = Image.new("RGB", (900, 320), "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=22)
    rows = [
        ("Test Name", "Result", "Reference Range"),
        ("Hemoglobin", "12.6 g/dL", "13.0 - 17.0"),
        ("25-OH Vitamin D", "19.5 ng/mL", "30 - 100"),
        ("Vitamin B12", "215 pg/mL", "200 - 900"),
    ]
    for idx, (col1, col2, col3) in enumerate(rows):
        y = 30 + idx * 62
        draw.text((30, y), col1, fill="black", font=font)
        draw.text((370, y), col2, fill="black", font=font)
        draw.text((620, y), col3, fill="black", font=font)
    return img


class LabOcrTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        main.Base.metadata.create_all(self.engine)
        main.SessionFactory = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)
        main.reset_rate_limits()
        self.client = TestClient(main.app)
        res = self.client.post("/api/auth/register", json={"email": "ocr@example.com", "password": "Password123!"})
        self.assertEqual(res.status_code, 201)
        res = self.client.post("/api/auth/login", json={"email": "ocr@example.com", "password": "Password123!"})
        self.assertEqual(res.status_code, 200)

    def tearDown(self):
        main.reset_rate_limits()
        self.engine.dispose()

    def test_extracts_markers_from_lab_photo_png(self):
        buf = BytesIO()
        _sample_report_image().save(buf, format="PNG")
        res = self.client.post(
            "/api/labs/extract",
            files={"file": ("report.png", buf.getvalue(), "image/png")},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertTrue(data["ocr_used"])
        self.assertEqual(data["source_kind"], "image_ocr")
        by_marker = {item["marker"]: item for item in data["tests"]}
        self.assertIn("Hemoglobin", by_marker)
        self.assertEqual(by_marker["Hemoglobin"]["value"], "12.6")
        self.assertIn("Vitamin D", by_marker)
        self.assertIn("Vitamin B12", by_marker)
        self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(res.headers.get("X-Frame-Options"), "DENY")

    def test_extracts_markers_from_scanned_pdf(self):
        buf = BytesIO()
        _sample_report_image().save(buf, format="PDF", resolution=150.0)
        res = self.client.post(
            "/api/labs/extract",
            files={"file": ("scanned_report.pdf", buf.getvalue(), "application/pdf")},
        )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertTrue(data["ocr_used"])
        self.assertEqual(data["source_kind"], "pdf_ocr")
        markers = {item["marker"] for item in data["tests"]}
        self.assertTrue({"Hemoglobin", "Vitamin D", "Vitamin B12"}.issubset(markers), markers)


if __name__ == "__main__":
    unittest.main()
