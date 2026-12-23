"""Local offline OCR helpers for blood test photos and scanned PDFs."""
from __future__ import annotations

from functools import lru_cache
from io import BytesIO
import re
from typing import Any

import numpy as np
from PIL import Image, ImageOps


IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
MAX_OCR_PDF_PAGES = 10


@lru_cache(maxsize=1)
def _ocr_engine() -> Any:
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR()


def _prepare_image_for_ocr(image: Image.Image) -> np.ndarray:
    """Fix EXIF rotation and normalize dimensions for accurate table text OCR."""
    image = ImageOps.exif_transpose(image)
    if image.mode != "RGB":
        image = image.convert("RGB")
    width, height = image.size
    longest = max(width, height)
    if longest < 1200 and longest > 0:
        scale = min(2.0, 1400 / longest)
        image = image.resize((int(width * scale), int(height * scale)), Image.Resampling.LANCZOS)
    elif longest > 2600:
        scale = 2400 / longest
        image = image.resize((int(width * scale), int(height * scale)), Image.Resampling.LANCZOS)
    return np.asarray(image)


def _boxes_to_lines(detections: list[Any] | None) -> str:
    """Reconstruct visual table rows from OCR bounding boxes (name | value | range)."""
    if not detections:
        return ""
    items: list[tuple[float, float, float, str]] = []
    for entry in detections:
        if not entry or len(entry) < 2:
            continue
        box, text = entry[0], str(entry[1] or "").strip()
        if not text:
            continue
        xs = [float(pt[0]) for pt in box]
        ys = [float(pt[1]) for pt in box]
        y_center = (min(ys) + max(ys)) / 2.0
        height = max(max(ys) - min(ys), 10.0)
        x_left = min(xs)
        items.append((y_center, x_left, height, text))
    if not items:
        return ""

    items.sort(key=lambda item: (item[0], item[1]))
    rows: list[list[tuple[float, float, float, str]]] = []
    for item in items:
        y_center, _, height, _ = item
        if rows:
            avg_y = sum(entry[0] for entry in rows[-1]) / len(rows[-1])
            avg_h = sum(entry[2] for entry in rows[-1]) / len(rows[-1])
            tolerance = max(min(avg_h, height) * 0.65, 10.0)
            if abs(y_center - avg_y) <= tolerance:
                rows[-1].append(item)
                continue
        rows.append([item])

    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda entry: entry[1])
        lines.append("  ".join(entry[3] for entry in row))
    return normalize_ocr_lab_text("\n".join(lines))


def normalize_ocr_lab_text(text: str) -> str:
    """Repair common spacing/glyph OCR noise on biomarker names and units."""
    replacements = (
        (r"\bha?\s*e\s*moglobin\b", "Hemoglobin"),
        (r"\bvit\s*amin\b", "Vitamin"),
        (r"\bfer\s*ritin\b", "Ferritin"),
        (r"\bcal\s*cium\b", "Calcium"),
        (r"\bmag\s*nesium\b", "Magnesium"),
        (r"\bfo\s*late\b", "Folate"),
        (r"\bnq\s*/\s*ml\b", "ng/mL"),
        (r"\bpq\s*/\s*ml\b", "pg/mL"),
        (r"\bmq\s*/\s*dl\b", "mg/dL"),
        (r"\bg\s*/\s*dl\b", "g/dL"),
    )
    cleaned = text
    for pattern, target in replacements:
        cleaned = re.sub(pattern, target, cleaned, flags=re.IGNORECASE)
    return cleaned


def ocr_image(image: Image.Image) -> str:
    """Extract layout-aware text lines from a PIL image."""
    engine = _ocr_engine()
    array = _prepare_image_for_ocr(image)
    detections, _ = engine(array)
    return _boxes_to_lines(detections)


def ocr_image_bytes(content: bytes) -> str:
    """Extract text from uploaded image bytes (.png, .jpg, .jpeg, .webp, etc.)."""
    with Image.open(BytesIO(content)) as image:
        return ocr_image(image)


def ocr_pdf_bytes(content: bytes, max_pages: int = MAX_OCR_PDF_PAGES) -> str:
    """Render scanned PDF pages via PDFium and extract OCR text lines."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(content)
    pages_text: list[str] = []
    try:
        limit = min(len(pdf), max_pages)
        for index in range(limit):
            page = pdf[index]
            try:
                bitmap = page.render(scale=2.0)
                pil_image = bitmap.to_pil()
            finally:
                page.close()
            extracted = ocr_image(pil_image)
            if extracted.strip():
                pages_text.append(extracted)
    finally:
        pdf.close()
    return "\n".join(pages_text)
