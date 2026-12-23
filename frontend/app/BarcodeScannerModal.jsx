"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera, CheckCircle2, CircleAlert, Plus, RotateCcw,
  ScanBarcode, ShieldCheck, Upload, VideoOff, X,
} from "lucide-react";

const VERDICT_META = {
  healthy: { tone: "is-healthy", emoji: "🟢", label: "Healthy to eat regularly" },
  moderate: { tone: "is-moderate", emoji: "🟡", label: "Moderate — watch portion" },
  limit: { tone: "is-limit", emoji: "🔴", label: "Limit — high sugar / salt / ultra-processed" },
  avoid: { tone: "is-avoid", emoji: "⛔", label: "Not suitable for your diet or allergies" },
};

export default function BarcodeScannerModal({ api, quickMeal, onClose, onAddProduct }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);
  const [cameraState, setCameraState] = useState("starting"); // starting | active | error | stopped
  const [cameraMsg, setCameraMsg] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [product, setProduct] = useState(null);
  const [detectorSupported] = useState(() => typeof window !== "undefined" && "BarcodeDetector" in window);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const lookupBarcode = useCallback(async (rawCode) => {
    const clean = String(rawCode || "").replace(/\D/g, "");
    if (clean.length < 8 || clean.length > 14) {
      setLookupError("Enter or scan a valid 8–14 digit product barcode.");
      return;
    }
    stopCamera();
    setCameraState("stopped");
    setLookingUp(true);
    setLookupError("");
    setManualCode(clean);
    try {
      const result = await api(`/api/foods/barcode/${encodeURIComponent(clean)}`);
      setProduct(result);
    } catch (err) {
      setLookupError(err.message || "Could not find this barcode product in Open Food Facts.");
    } finally {
      setLookingUp(false);
    }
  }, [api, stopCamera]);

  const startCamera = useCallback(async () => {
    setProduct(null);
    setLookupError("");
    setCameraMsg("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraMsg("Camera API is unavailable in this browser context. Upload a barcode photo or enter digits below.");
      return;
    }
    setCameraState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState("active");
    } catch (err) {
      setCameraState("error");
      setCameraMsg(
        err?.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access or upload a barcode image / enter digits below."
          : "No active camera detected. Upload a barcode image or enter the barcode digits below."
      );
    }
  }, []);

  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (cameraState !== "active" || !detectorSupported || product || lookingUp) return;
    let cancelled = false;
    let detector;
    try {
      detector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"],
      });
    } catch {
      detector = new window.BarcodeDetector();
    }
    const timer = setInterval(async () => {
      if (cancelled || !videoRef.current || videoRef.current.readyState < 2) return;
      try {
        const codes = await detector.detect(videoRef.current);
        const hit = codes?.find((c) => /^\d{8,14}$/.test(String(c.rawValue || "")));
        if (hit && !cancelled) {
          cancelled = true;
          lookupBarcode(hit.rawValue);
        }
      } catch { /* wait next frame */ }
    }, 200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cameraState, detectorSupported, product, lookingUp, lookupBarcode]);

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLookupError("");
    if (!detectorSupported) {
      setLookupError("Automatic image barcode detection requires Chrome or Edge. Please type the barcode digits below.");
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector();
      const codes = await detector.detect(bitmap);
      bitmap.close?.();
      const hit = codes?.find((c) => /^\d{8,14}$/.test(String(c.rawValue || "")));
      if (!hit) {
        setLookupError("No readable barcode found in that photo. Try a clearer photo or enter digits manually.");
        return;
      }
      lookupBarcode(hit.rawValue);
    } catch {
      setLookupError("Could not read a barcode from that image.");
    }
  }

  const analysis = product?.health_analysis;
  const verdictInfo = analysis ? (VERDICT_META[analysis.verdict] || VERDICT_META.moderate) : null;

  return (
    <div className="catalog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="panel barcode-scanner-modal" role="dialog" aria-modal="true" aria-label="Live barcode scanner">
        <div className="modal-head" style={{ marginBottom: 8 }}>
          <div>
            <span className="eyebrow"><ScanBarcode size={13} /> LIVE BARCODE &amp; HEALTH CHECK</span>
            <h2 style={{ margin: "4px 0 2px" }}>{product ? product.name : "Scan food barcode"}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {product
                ? `${product.brand ? `${product.brand} · ` : ""}Barcode ${product.barcode} · per 100 g`
                : "Point your camera at a packaged food barcode to inspect nutrients & see if it’s healthy to eat."}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close scanner"><X size={20} /></button>
        </div>

        {!product && (
          <div className="barcode-camera-stage">
            <video ref={videoRef} className={`barcode-video${cameraState === "active" ? " is-live" : ""}`} playsInline muted />
            {cameraState === "active" && (
              <div className="barcode-reticle" aria-hidden="true">
                <span className="barcode-laser" />
                <small>{detectorSupported ? "Align barcode inside frame…" : "Camera active (enter digits below if browser lacks auto-scan)"}</small>
              </div>
            )}
            {cameraState === "starting" && (
              <div className="barcode-camera-placeholder">
                <Camera size={28} />
                <b>Opening camera…</b>
                <small>Please allow camera permission in your browser prompt.</small>
              </div>
            )}
            {cameraState === "error" && (
              <div className="barcode-camera-placeholder is-error">
                <VideoOff size={28} />
                <b>Camera unavailable</b>
                <small>{cameraMsg}</small>
                <button type="button" className="button secondary-button" style={{ marginTop: 8 }} onClick={startCamera}>
                  <RotateCcw size={14} /> Retry camera
                </button>
              </div>
            )}
            {cameraState === "stopped" && lookingUp && (
              <div className="barcode-camera-placeholder">
                <ScanBarcode size={28} />
                <b>Fetching nutrition &amp; health score…</b>
                <small>Checking Open Food Facts for barcode {manualCode}</small>
              </div>
            )}
          </div>
        )}

        {!product && (
          <div className="barcode-fallback-bar">
            <form
              style={{ display: "flex", gap: 8, flex: 1 }}
              onSubmit={(e) => { e.preventDefault(); lookupBarcode(manualCode); }}
            >
              <input
                type="text"
                inputMode="numeric"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Or enter 8–14 digit barcode (e.g. 8901058851234)"
                aria-label="Barcode number"
              />
              <button type="submit" className="button primary-button" disabled={lookingUp}>
                {lookingUp ? "Checking…" : "Check"}
              </button>
            </form>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={handleImageUpload} />
            <button type="button" className="button secondary-button" onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> Scan photo
            </button>
          </div>
        )}

        {lookupError && <p className="error-banner" role="alert"><CircleAlert size={16} /> {lookupError}</p>}

        {product && (
          <div className="barcode-result-view">
            {verdictInfo && (
              <div className={`barcode-verdict-card ${verdictInfo.tone}`}>
                <div className="barcode-verdict-head">
                  {analysis.image_url && <img src={analysis.image_url} alt={product.name} className="barcode-product-thumb" />}
                  <div style={{ flex: 1 }}>
                    <span className="barcode-verdict-pill">{verdictInfo.emoji} {verdictInfo.label}</span>
                    <h3>{analysis.headline}</h3>
                    <div className="barcode-badges-row">
                      {analysis.nutriscore_grade && <span className={`pill nutriscore-${analysis.nutriscore_grade.toLowerCase()}`}>Nutri-Score {analysis.nutriscore_grade}</span>}
                      {analysis.nova_group && <span className="pill pill-neutral">NOVA Group {analysis.nova_group}</span>}
                    </div>
                  </div>
                </div>

                {(analysis.pros?.length > 0 || analysis.concerns?.length > 0) && (
                  <div className="barcode-reasons-grid">
                    {analysis.pros?.length > 0 && (
                      <ul>
                        {analysis.pros.map((item, i) => (
                          <li key={i} className="is-pro"><CheckCircle2 size={13} /> {item}</li>
                        ))}
                      </ul>
                    )}
                    {analysis.concerns?.length > 0 && (
                      <ul>
                        {analysis.concerns.map((item, i) => (
                          <li key={i} className="is-con"><CircleAlert size={13} /> {item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="scaled-nutrition">
              <div className="scaled-nutrition-head">
                <span>Nutrition facts per 100 g</span>
                <b>{Math.round(product.calories || 0)} kcal</b>
              </div>
              <div className="scaled-nutrition-grid">
                {[
                  ["Protein", product.protein, "g", "protein"],
                  ["Carbs", product.carbs, "g", "carbs"],
                  ["Sugar", analysis?.sugars_100g, "g", "iron"],
                  ["Fat", product.fat, "g", "fat"],
                  ["Sat Fat", analysis?.saturated_fat_100g, "g", "fat"],
                  ["Fiber", product.fiber, "g", "fiber"],
                  ["Sodium", analysis?.sodium_mg, "mg", "vitd"],
                  ["Iron", product.iron, "mg", "iron"],
                  ...(product.calcium != null ? [["Calcium", product.calcium, "mg", "b12"]] : []),
                  ...(product.vitamin_c != null ? [["Vit C", product.vitamin_c, "mg", "vitd"]] : []),
                  ...(product.vitamin_d > 0 ? [["Vit D", product.vitamin_d, "µg", "vitd"]] : []),
                  ...(product.vitamin_b12 > 0 ? [["Vit B12", product.vitamin_b12, "µg", "b12"]] : []),
                ].filter(([, val]) => val != null).map(([label, val, unit, style]) => (
                  <div className={`scaled-nutrient ${style}`} key={label}>
                    <small>{label}</small>
                    <b>{Number(val || 0).toFixed(label === "Sodium" || label === "Calcium" ? 0 : 1)}<i>{unit}</i></b>
                  </div>
                ))}
              </div>
            </div>

            {analysis?.ingredients_text && (
              <p className="muted" style={{ fontSize: 11, margin: 0, lineHeight: 1.45 }}>
                <b>Ingredients:</b> {analysis.ingredients_text}
              </p>
            )}

            <div className="barcode-result-actions">
              <button type="button" className="button secondary-button" onClick={startCamera}>
                <RotateCcw size={15} /> Scan another
              </button>
              <button
                type="button"
                className="button primary-button"
                onClick={() => {
                  onClose();
                  onAddProduct(product, quickMeal || "Snacks");
                }}
              >
                <Plus size={16} /> Log to {quickMeal || "Food Diary"}
              </button>
            </div>
          </div>
        )}

        <div className="medical-note" style={{ marginTop: 0 }}>
          <ShieldCheck size={16} /> Product nutrition &amp; health ratings come from Open Food Facts labels and general WHO / Nutri-Score thresholds.
        </div>
      </section>
    </div>
  );
}
