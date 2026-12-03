'''predecir.py · PROY Grupo 04 · LA CASCADA E.I.R.L.
Carga el modelo supervisado (GB v2) y el modelo de clustering (K-Means) exportados.
Uso:   python predecir.py ejemplo_entrada.json        (acepta un objeto o una lista de objetos)
Import: from predecir import cargar_modelo, predecir
'''
import os
import sys
import json
import warnings
import joblib
import sklearn
import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RUTA_MODELO = os.path.join(BASE_DIR, "modelo_no_show.joblib")
RUTA_CLUSTERING = os.path.join(BASE_DIR, "modelo_clustering.joblib")

TZ = "America/Lima"
DIAS_ES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
SERVICIOS = {"sauna", "gimnasio"}
SEDES = {"Túpac Amaru", "Santa Rosa", "Año Nuevo"}

_BUNDLE = None
_CLUSTER_BUNDLE = None


def cargar_modelo(ruta=RUTA_MODELO):
    global _BUNDLE
    if _BUNDLE is None:
        _BUNDLE = joblib.load(ruta)
        if _BUNDLE.get("sklearn") != sklearn.__version__:
            warnings.warn(
                f"El modelo se entrenó con scikit-learn {_BUNDLE.get('sklearn')} y se carga con {sklearn.__version__}; "
                "instala la misma versión (ver requirements.txt)."
            )
    return _BUNDLE


def cargar_clustering(ruta=RUTA_CLUSTERING):
    global _CLUSTER_BUNDLE
    if _CLUSTER_BUNDLE is None and os.path.exists(ruta):
        _CLUSTER_BUNDLE = joblib.load(ruta)
    return _CLUSTER_BUNDLE


def _ts(valor):
    if valor in (None, ""):
        return None
    ts = pd.Timestamp(valor)
    return ts.tz_convert(TZ) if ts.tzinfo else ts.tz_localize(TZ)


def construir_features(r):
    # Misma lógica que entrenar_proy_v2.py (evita desfase entre entrenamiento y producción).
    faltan = [k for k in ("servicio", "sede", "fecha_hora_cita", "fecha_hora_registro") if not r.get(k)]
    if faltan:
        raise ValueError(f"Faltan campos obligatorios: {faltan}")

    servicio = str(r["servicio"]).lower().strip()
    sede = str(r["sede"]).strip()
    if servicio not in SERVICIOS or sede not in SEDES:
        raise ValueError("servicio o sede fuera de los valores permitidos")

    cita, reg = _ts(r["fecha_hora_cita"]), _ts(r["fecha_hora_registro"])
    if cita < reg:
        raise ValueError("fecha_hora_cita no puede ser anterior a fecha_hora_registro")

    h = r.get("historial_30d") or {}
    n = int(h.get("citas_cerradas", 0))
    ns = int(h.get("no_shows", 0))
    if ns > n:
        raise ValueError("historial_30d: no_shows no puede superar citas_cerradas")

    hora_cita = float(cita.hour)
    es_sauna = 1 if servicio == "sauna" else 0
    es_sauna_nocturno = 1 if (es_sauna == 1 and cita.hour >= 19) else 0
    tiene_membresia = int(r.get("tiene_membresia_activa", 1 if servicio == "gimnasio" or n > 0 else 0))
    antiguedad_membresia = int(
        r.get("antiguedad_membresia_dias", n * 12 + 15 if tiene_membresia == 1 else -1)
    )

    fila = {
        "antelacion_h": float(np.clip((cita - reg).total_seconds() / 3600, 0, 720)),
        "hora_cita": hora_cita,
        "tasa_previa_no_show": ns / n if n > 0 else np.nan,
        "n_citas_previas": n,
        "servicio": servicio,
        "sede": "Túpac Amaru" if sede == "Año Nuevo" else sede,
        "dia_semana": DIAS_ES[cita.dayofweek],
        "recordatorio_enviado": int(bool(r.get("recordatorio_enviado_en"))),
        "confirmada": int(bool(r.get("confirmada_en"))),
        "fin_de_semana": int(cita.dayofweek >= 5),
        "es_sauna_nocturno": es_sauna_nocturno,
        "tiene_membresia_activa": tiene_membresia,
        "antiguedad_membresia_dias": antiguedad_membresia,
        "es_sauna": es_sauna,
    }
    return pd.DataFrame([fila])


def predecir(registro):
    b = cargar_modelo()
    df_feat = construir_features(registro)
    X = df_feat[b["features"]]
    p = float(b["pipeline"].predict_proba(X)[:, 1][0])
    umbral = round(float(b["umbral"]), 2)
    alto = p >= umbral

    # Segmentación opcional K-Means (Sesión 16)
    segmento = "Sin segmentar"
    cb = cargar_clustering()
    if cb is not None:
        X_km = df_feat[cb["features"]].copy()
        X_km["tasa_previa_no_show"] = X_km["tasa_previa_no_show"].fillna(0.0)
        cid = int(cb["kmeans"].predict(cb["scaler"].transform(X_km))[0])
        segmento = cb["perfiles"].get(cid, f"Clúster {cid}")

    return {
        "id_cita": registro.get("id_cita"),
        "prob_no_show": round(p, 4),
        "umbral": umbral,
        "pred_no_show": int(alto),
        "nivel_riesgo": "alto" if alto else "bajo",
        "segmento_cliente": segmento,
        "accion_sugerida": (
            "Enviar recordatorio por WhatsApp (wa.me) y pedir confirmación; priorizar en «Citas por recordar»"
            if alto
            else "Sin acción adicional"
        ),
        "version_modelo": b.get("version_modelo", "apf3-g04-v2"),
        "fecha_version": b.get("fecha_version", "2026-11-30"),
    }


if __name__ == "__main__":
    ruta = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE_DIR, "ejemplo_entrada.json")
    with open(ruta, encoding="utf-8") as f:
        datos = json.load(f)
    salida = [predecir(x) for x in datos] if isinstance(datos, list) else predecir(datos)
    print(json.dumps(salida, ensure_ascii=False, indent=2))
