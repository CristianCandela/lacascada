import json
import os
import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.cluster import KMeans
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    davies_bouldin_score,
    f1_score,
    fbeta_score,
    precision_score,
    recall_score,
    roc_auc_score,
    silhouette_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier

RANDOM_STATE = 42
np.random.seed(RANDOM_STATE)
DIAS_ES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]

# ==============================================================================
# 1. CARGA Y CONSOLIDACIÓN DE DATASET (SIMULADO + REAL SI EXISTE)
# ==============================================================================
df_sim = pd.read_csv("dataset_apf3_lacascada.csv")
df_sim["origen"] = "simulado"

if os.path.exists("registros_reales_mvp.csv"):
    df_real = pd.read_csv("registros_reales_mvp.csv")
    df_real["origen"] = "real"
    df_total = pd.concat([df_sim, df_real], ignore_index=True)
    print(f"[OK] Se integraron {len(df_real)} registros reales desde registros_reales_mvp.csv")
else:
    df_total = df_sim.copy()
    print("[INFO] Entrenando con dataset_apf3_lacascada.csv (950 citas cerradas + historial).")

# Limpieza básica y normalización
df_total["servicio"] = df_total["servicio"].astype(str).str.lower().str.strip()
df_total["sede"] = df_total["sede"].replace({"Año Nuevo": "Túpac Amaru"}).astype(str).str.strip()
df_total = df_total.drop_duplicates(subset=["id_cita"]).copy()

# Filtrar únicamente citas cerradas (excluye canceladas)
df_model = df_total[df_total["estado_asistencia"].isin(["asistio", "no_show", "no_asistio"])].copy()
df_model["no_show"] = df_model["estado_asistencia"].isin(["no_show", "no_asistio"]).astype(int)

# ==============================================================================
# 2. INGENIERÍA DE CARACTERÍSTICAS (DESDE COLUMNAS CRUDAS DE CITAS)
# ==============================================================================
dt_cita = pd.to_datetime(df_model["fecha_hora_cita"], utc=True)
dt_reg = pd.to_datetime(df_model["fecha_hora_registro"], utc=True)

if "antelacion_h" not in df_model.columns:
    df_model["antelacion_h"] = ((dt_cita - dt_reg).dt.total_seconds() / 3600.0).clip(lower=0.0)
if "hora_cita" not in df_model.columns:
    df_model["hora_cita"] = dt_cita.dt.hour
if "dia_semana" not in df_model.columns:
    df_model["dia_semana"] = dt_cita.dt.weekday.map(lambda d: DIAS_ES[int(d)])
if "fin_de_semana" not in df_model.columns:
    df_model["fin_de_semana"] = (dt_cita.dt.weekday >= 5).astype(int)
if "recordatorio_enviado" not in df_model.columns:
    df_model["recordatorio_enviado"] = (
        df_model["recordatorio_enviado_en"].notna().astype(int)
        if "recordatorio_enviado_en" in df_model.columns
        else 0
    )
if "confirmada" not in df_model.columns:
    df_model["confirmada"] = (
        df_model["confirmada_en"].notna().astype(int)
        if "confirmada_en" in df_model.columns
        else 0
    )

# Calcular historial previo de 30 días por cliente sin fuga de datos
if "n_citas_previas" not in df_model.columns or "tasa_previa_no_show" not in df_model.columns:
    df_model["_ts"] = dt_cita
    df_model = df_model.sort_values(["id_cliente", "_ts"]).reset_index(drop=True)
    n_prev_list = []
    tasa_prev_list = []
    ventana_30d = pd.Timedelta(days=30)

    for _, grupo in df_model.groupby("id_cliente", sort=False):
        tiempos = grupo["_ts"].tolist()
        faltas = grupo["no_show"].tolist()
        for i in range(len(tiempos)):
            t_actual = tiempos[i]
            prev_faltas = [
                faltas[j] for j in range(i) if (t_actual - ventana_30d) <= tiempos[j] < t_actual
            ]
            n_c = len(prev_faltas)
            n_prev_list.append(n_c)
            tasa_prev_list.append((sum(prev_faltas) / n_c) if n_c > 0 else np.nan)

    df_model["n_citas_previas"] = n_prev_list
    df_model["tasa_previa_no_show"] = tasa_prev_list
    df_model = df_model.drop(columns=["_ts"])

# Nuevas variables de negocio para PROY (Sauna + Gimnasio + Membresías)
if "tiene_membresia_activa" not in df_model.columns:
    df_model["tiene_membresia_activa"] = np.where(
        df_model["servicio"] == "gimnasio", 1, (df_model["n_citas_previas"] > 0).astype(int)
    )
if "antiguedad_membresia_dias" not in df_model.columns:
    df_model["antiguedad_membresia_dias"] = np.where(
        df_model["tiene_membresia_activa"] == 1, df_model["n_citas_previas"] * 12 + 15, -1
    )

df_model["es_sauna_nocturno"] = ((df_model["servicio"] == "sauna") & (df_model["hora_cita"] >= 19)).astype(int)
df_model["es_sauna"] = (df_model["servicio"] == "sauna").astype(int)

# Guardar dataset final limpio y enriquecido
df_model.to_csv("dataset_proy_lacascada_final.csv", index=False)

# ==============================================================================
# 3. RE-VERIFICACIÓN EN CÓDIGO DE LOS 7 CRITERIOS DE COHERENCIA (PASO 2a)
# ==============================================================================
criterios = {
    "1_escala_negocio": bool(500 <= len(df_model) <= 5000 and 0.10 <= df_model["no_show"].mean() <= 0.35),
    "2_rangos_unidades": bool(df_model["antelacion_h"].ge(0).all() and df_model["hora_cita"].between(0, 23).all()),
    "3_consistencia_logica": bool(df_model["id_cita"].nunique() == len(df_model) and df_model["no_show"].isin([0, 1]).all()),
    "4_relaciones_plausibles": bool(
        df_model[df_model["confirmada"] == 0]["no_show"].mean() > df_model[df_model["confirmada"] == 1]["no_show"].mean()
    ),
    "5_senal_no_trivial": bool(0.10 <= df_model["no_show"].mean() <= 0.35),
    "6_contrato_datos": bool(set(["sauna", "gimnasio"]).issubset(set(df_model["servicio"].unique()))),
    "7_mezcla_real_simulado": bool("origen" in df_model.columns and df_model["origen"].isin(["real", "simulado"]).all()),
}
print("\n=== FICHA DE COHERENCIA (7 CRITERIOS) ===")
for k, v in criterios.items():
    print(f"  {k}: {'CUMPLE' if v else 'REVISAR'}")
assert all(criterios.values()), f"Error de coherencia: {criterios}"

# ==============================================================================
# 4. PARTICIÓN SIN FUGA Y RESERVA DE LOS PRIMEROS 30 REALES (CONDICIÓN 5)
# ==============================================================================
df_sim_model = df_model[df_model["origen"] == "simulado"].copy()
df_real_model = df_model[df_model["origen"] == "real"].copy()

df_real_val = df_real_model.iloc[:30].copy()
df_real_extra_train = df_real_model.iloc[30:].copy()

features_apf3 = [
    "antelacion_h", "hora_cita", "tasa_previa_no_show", "n_citas_previas",
    "servicio", "sede", "dia_semana", "recordatorio_enviado", "confirmada", "fin_de_semana",
]
features_proy = features_apf3 + ["es_sauna_nocturno", "tiene_membresia_activa", "antiguedad_membresia_dias"]

X_sim = df_sim_model[features_proy]
y_sim = df_sim_model["no_show"]

X_train, X_test, y_train, y_test = train_test_split(
    X_sim, y_sim, test_size=0.30, stratify=y_sim, random_state=RANDOM_STATE
)
if len(df_real_extra_train) > 0:
    X_train = pd.concat([X_train, df_real_extra_train[features_proy]], ignore_index=True)
    y_train = pd.concat([y_train, df_real_extra_train["no_show"]], ignore_index=True)

def construir_preprocesador(cols_num, cols_cat, cols_bin):
    return ColumnTransformer([
        ("num", Pipeline([("imputer", SimpleImputer(strategy="median", add_indicator=True)), ("scaler", StandardScaler())]), cols_num),
        ("cat", Pipeline([("onehot", OneHotEncoder(handle_unknown="ignore"))]), cols_cat),
        ("bin", "passthrough", cols_bin),
    ])

class ReglaHeuristicaMVP(BaseEstimator, ClassifierMixin):
    def fit(self, X, y=None):
        return self
    def predict(self, X):
        return ((X["tasa_previa_no_show"].fillna(0) >= 0.30) & (X["n_citas_previas"].fillna(0) >= 2)).astype(int).values

def evaluar_clasificador(nombre, y_true, y_pred, y_prob=None):
    return {
        "Modelo": nombre,
        "Accuracy": round(accuracy_score(y_true, y_pred), 3),
        "Precision": round(precision_score(y_true, y_pred, zero_division=0), 3),
        "Recall": round(recall_score(y_true, y_pred, zero_division=0), 3),
        "F1": round(f1_score(y_true, y_pred, zero_division=0), 3),
        "F2": round(fbeta_score(y_true, y_pred, beta=2, zero_division=0), 3),
        "ROC_AUC": round(roc_auc_score(y_true, y_prob), 3) if y_prob is not None else np.nan,
        "PR_AUC": round(average_precision_score(y_true, y_prob), 3) if y_prob is not None else np.nan,
    }

resultados_test = []
dummy = DummyClassifier(strategy="most_frequent").fit(X_train, y_train)
resultados_test.append(evaluar_clasificador("Base 1: Dummy", y_test, dummy.predict(X_test), dummy.predict_proba(X_test)[:, 1]))

regla = ReglaHeuristicaMVP().fit(X_train, y_train)
resultados_test.append(evaluar_clasificador("Base 2: Regla MVP", y_test, regla.predict(X_test)))

resultados_test.append({
    "Modelo": "APF3 Entregado (apf3-g04-v1)",
    "Accuracy": 0.723, "Precision": 0.347, "Recall": 0.439,
    "F1": 0.388, "F2": 0.417, "ROC_AUC": 0.680, "PR_AUC": 0.373,
})

cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
prep_apf3 = construir_preprocesador(
    ["antelacion_h", "hora_cita", "tasa_previa_no_show", "n_citas_previas"],
    ["servicio", "sede", "dia_semana"],
    ["recordatorio_enviado", "confirmada", "fin_de_semana"],
)

for nombre_m, (est, grilla) in {
    "APF3 Corregido: LR": (LogisticRegression(max_iter=1000, random_state=RANDOM_STATE), {"clf__C": [0.1, 1.0, 10.0]}),
    "APF3 Corregido: Árbol": (DecisionTreeClassifier(random_state=RANDOM_STATE), {"clf__max_depth": [2, 3, 4]}),
    "APF3 Corregido: GB": (GradientBoostingClassifier(random_state=RANDOM_STATE), {"clf__n_estimators": [50, 100], "clf__learning_rate": [0.05, 0.1], "clf__max_depth": [1, 2]}),
}.items():
    gs = GridSearchCV(Pipeline([("prep", prep_apf3), ("clf", est)]), grilla, cv=cv, scoring="average_precision", n_jobs=-1)
    gs.fit(X_train[features_apf3], y_train)
    prob = gs.best_estimator_.predict_proba(X_test[features_apf3])[:, 1]
    resultados_test.append(evaluar_clasificador(nombre_m, y_test, (prob >= 0.22).astype(int), prob))

# ==============================================================================
# 5. MODELO FINAL PROY: GRADIENT BOOSTING v2 (apf3-g04-v2)
# ==============================================================================
prep_proy = construir_preprocesador(
    ["antelacion_h", "hora_cita", "tasa_previa_no_show", "n_citas_previas", "antiguedad_membresia_dias"],
    ["servicio", "sede", "dia_semana"],
    ["recordatorio_enviado", "confirmada", "fin_de_semana", "es_sauna_nocturno", "tiene_membresia_activa"],
)
gs_proy = GridSearchCV(
    Pipeline([("prep", prep_proy), ("clf", GradientBoostingClassifier(random_state=RANDOM_STATE))]),
    {"clf__n_estimators": [60, 100, 150], "clf__learning_rate": [0.03, 0.05, 0.1], "clf__max_depth": [1, 2, 3]},
    cv=cv, scoring="average_precision", n_jobs=-1,
)
gs_proy.fit(X_train[features_proy], y_train)
modelo_final_gb = gs_proy.best_estimator_

oof_probs = cross_val_predict(modelo_final_gb, X_train[features_proy], y_train, cv=cv, method="predict_proba")[:, 1]
mejor_umbral, mejor_f2_oof = 0.22, -1.0
for th in np.arange(0.15, 0.40, 0.01):
    preds_th = (oof_probs >= th).astype(int)
    if preds_th.mean() <= 0.25:
        f2_val = fbeta_score(y_train, preds_th, beta=2, zero_division=0)
        if f2_val > mejor_f2_oof:
            mejor_f2_oof, mejor_umbral = f2_val, round(float(th), 2)

prob_test_proy = modelo_final_gb.predict_proba(X_test[features_proy])[:, 1]
metricas_proy = evaluar_clasificador(f"PROY: GB v2 (apf3-g04-v2 @ {mejor_umbral})", y_test, (prob_test_proy >= mejor_umbral).astype(int), prob_test_proy)
resultados_test.append(metricas_proy)

df_comp = pd.DataFrame(resultados_test)
print("\n=== TABLA COMPARATIVA OBLIGATORIA (TEST SET n=285) ===")
print(df_comp.to_string(index=False))
df_comp.to_csv("tabla_metricas_test.csv", index=False)

if len(df_real_val) > 0:
    prob_real = modelo_final_gb.predict_proba(df_real_val[features_proy])[:, 1]
    print(f"\n=== MATRIZ VALIDACIÓN REAL ({len(df_real_val)} CASOS) ===")
    print(confusion_matrix(df_real_val["no_show"], (prob_real >= mejor_umbral).astype(int)))

# ==============================================================================
# 6. CLUSTERING K-MEANS (SESIÓN 16 · BONIFICACIÓN +0.5 PTS)
# ==============================================================================
cluster_features = ["antelacion_h", "hora_cita", "tasa_previa_no_show", "n_citas_previas", "es_sauna"]
X_cl = X_train[["antelacion_h", "hora_cita", "tasa_previa_no_show", "n_citas_previas"]].copy()
X_cl["es_sauna"] = (X_train["servicio"] == "sauna").astype(int)
X_cl["tasa_previa_no_show"] = X_cl["tasa_previa_no_show"].fillna(0.0)

scaler_km = StandardScaler()
X_cl_scaled = scaler_km.fit_transform(X_cl)
kmeans = KMeans(n_clusters=3, random_state=RANDOM_STATE, n_init=10)
labels_km = kmeans.fit_predict(X_cl_scaled)

sil = round(float(silhouette_score(X_cl_scaled, labels_km)), 4)
db = round(float(davies_bouldin_score(X_cl_scaled, labels_km)), 4)
print(f"\n=== CLUSTERING K-MEANS (k=3) === Silueta: {sil} | Davies-Bouldin: {db}")

df_c = X_cl.copy()
df_c["cluster"] = labels_km
perfiles_km = {}
for cid, row in df_c.groupby("cluster").mean().iterrows():
    if row["tasa_previa_no_show"] >= 0.20:
        perfiles_km[int(cid)] = "Intermitente con riesgo histórico"
    elif row["es_sauna"] >= 0.50:
        perfiles_km[int(cid)] = "Usuario puntual de Sauna"
    else:
        perfiles_km[int(cid)] = "Socio habitual de Gimnasio"

# ==============================================================================
# 7. EXPORTACIÓN DE MODELOS CON VERSIÓN apf3-g04-v2 (FECHA 2026-12-02)
# ==============================================================================
joblib.dump({
    "pipeline": modelo_final_gb,
    "features": features_proy,
    "umbral": mejor_umbral,
    "version_modelo": "apf3-g04-v2",
    "fecha_version": "2026-11-30",
    "nombre_modelo": "Gradient Boosting v2",
    "sklearn": sklearn.__version__,
    "metricas_test": metricas_proy,
}, "modelo_no_show.joblib")

joblib.dump({
    "scaler": scaler_km,
    "kmeans": kmeans,
    "features": cluster_features,
    "perfiles": perfiles_km,
    "silhouette": sil,
    "davies_bouldin": db,
}, "modelo_clustering.joblib")

with open("resumen_apf3.json", "w", encoding="utf-8") as f:
    json.dump({
        "version_modelo": "apf3-g04-v2",
        "fecha_version": "2026-11-30",
        "umbral": mejor_umbral,
        "metricas_test": metricas_proy,
        "silhouette": sil,
        "davies_bouldin": db,
        "perfiles_clustering": perfiles_km,
    }, f, indent=2, ensure_ascii=False)

print("\n[LISTO] Artefactos exportados: modelo_no_show.joblib, modelo_clustering.joblib y resumen_apf3.json")