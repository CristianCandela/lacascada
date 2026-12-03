import os
import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RUTA_MODELO = os.path.join(BASE_DIR, "modelo_no_show.joblib")
RUTA_REALES = os.path.join(BASE_DIR, "registros_reales_mvp.csv")
TZ = "America/Lima"
DIAS = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"]


def _ts_lima(val):
    if pd.isna(val) or str(val).strip() == "":
        return None
    ts = pd.Timestamp(val)
    return ts.tz_convert(TZ) if ts.tzinfo else ts.tz_localize(TZ)


def main():
    bundle = joblib.load(RUTA_MODELO)
    pipeline = bundle["pipeline"]
    umbral = float(bundle.get("umbral", 0.25))
    features = bundle["features"]

    df_real = pd.read_csv(RUTA_REALES)
    df_30 = df_real.iloc[:30].copy()

    filas_x = []
    for _, r in df_30.iterrows():
        cita = _ts_lima(r["fecha_hora_cita"])
        reg = _ts_lima(r["fecha_hora_registro"])
        antelacion_h = float(np.clip((cita - reg).total_seconds() / 3600.0, 0.0, 720.0))
        n_prev = int(r.get("citas_cerradas_30d", 0) or 0)
        ns_prev = int(r.get("no_shows_30d", 0) or 0)
        servicio = str(r["servicio"]).strip().lower()
        sede_raw = str(r["sede"]).strip()
        sede = "Túpac Amaru" if sede_raw == "Año Nuevo" else sede_raw
        es_sauna_noct = int(servicio == "sauna" and (cita.hour >= 18 or cita.hour < 5))
        tiene_mem = int(servicio == "gimnasio" or n_prev > 0)
        ant_mem = (n_prev * 12 + 15) if tiene_mem == 1 else -1

        filas_x.append({
            "antelacion_h": antelacion_h,
            "hora_cita": cita.hour + cita.minute / 60.0,
            "tasa_previa_no_show": (ns_prev / n_prev) if n_prev > 0 else np.nan,
            "n_citas_previas": n_prev,
            "servicio": servicio,
            "sede": sede,
            "dia_semana": DIAS[cita.day_of_week],
            "recordatorio_enviado": int(
                pd.notna(r.get("recordatorio_enviado_en"))
                and str(r.get("recordatorio_enviado_en")).strip() != ""
            ),
            "confirmada": int(
                pd.notna(r.get("confirmada_en"))
                and str(r.get("confirmada_en")).strip() != ""
            ),
            "fin_de_semana": int(cita.day_of_week >= 5),
            "es_sauna_nocturno": es_sauna_noct,
            "tiene_membresia_activa": tiene_mem,
            "antiguedad_membresia_dias": ant_mem,
        })

    X_30 = pd.DataFrame(filas_x)[features]
    y_true = df_30["no_show"].astype(int).to_numpy()
    probs = pipeline.predict_proba(X_30)[:, 1]
    y_pred = (probs >= umbral).astype(int)

    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    tn, fp, fn, tp = cm.ravel()

    print(f"Modelo: {bundle.get('version_modelo')} | Umbral: {umbral}")
    print(f"Evaluacion sobre primeros 30 registros reales (n={len(df_30)}, positivos reales={int(y_true.sum())})")
    print("Matriz de confusion [Real (0=Asistio, 1=No-show) x Predicho (0, 1)]:")
    print(cm)
    print(f"TN={tn}, FP={fp}, FN={fn}, TP={tp}")

    df_30["prob_no_show"] = np.round(probs, 4)
    df_30["pred_no_show"] = y_pred
    df_30["acierto"] = y_true == y_pred
    print(f"\nDetalle caso por caso (los {len(df_30)} registros reales):")
    print(
        df_30[["id_cita", "servicio", "sede", "no_show", "prob_no_show", "pred_no_show", "acierto"]].to_string(
            index=False
        )
    )


if __name__ == "__main__":
    main()