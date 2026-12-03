# Registro de Cambios (CHANGELOG) — Sauna y Gimnasio La Cascada

## [PROY - v2] - 2026-11-30
### Agregado
- Reentrenamiento del modelo Gradient Boosting (`apf3-g04-v2`, umbral `0.25`) incorporando variables de membresía activa, antigüedad de membresía y turnos nocturnos de sauna (`Accuracy = 0.730`, `Precision = 0.372`, `Recall = 0.509`, `F1 = 0.430`, `F2 = 0.474` en conjunto de prueba `n=285`).
- Integración de **100 registros reales cerrados y anonimizados** (`origen = real`, Ley N.° 29733) en `ml/registros_reales_mvp.csv`, verificando el cumplimiento de los 7 criterios de coherencia (`7/7 CUMPLE`).
- Script de comprobación externa `ml/evaluar_30_reales.py` sobre los primeros **30 registros reales** aislados del entrenamiento (`23/30` aciertos, `76.7 %`, matriz de confusión `TN=21, FP=1, FN=6, TP=2`).
- Modelo no supervisado **K-Means Clustering** (`k=3`, `modelo_clustering.joblib`, Silueta `0.2524`, Davies-Bouldin `1.5152`) para segmentación operativa de socios.
- Migración SQL `supabase/migrations/20261203000000_auditoria_predicciones_ml.sql` y tabla `public.auditoria_predicciones_ml` en Supabase conectada desde `web/src/services/prediccionNoShow.js` (con respaldo en `localStorage` para modo mock/contingencia) para registrar entrada, salida, probabilidad, segmento, versión del modelo y fecha/hora de cada inferencia.
- Sección **Analítica Predictiva ML** en Administración (`PantallasAdmin.jsx`) con métricas de Sauna y Gimnasio, ingresos en riesgo (S/) y log de auditoría en vivo.
- Degradación controlada con timeout (`AbortController` 5 s) y regla heurística de respaldo (`regla-respaldo-mvp`) en `prediccionNoShow.js` y `CitasPorRecordar.jsx`.

### Corregido
- Alineación del nombre de la tabla de auditoría en Supabase (`public.auditoria_predicciones_ml`) y de las métricas finales de `apf3-g04-v2` (umbral `0.25`) entre código, servicios y documentación.
- Unificación de separador decimal (`.`) entre Google Colab, `predecir.py`, `api.py` y `ejemplo_salida.json`.
- Declaración explícita de grillas de hiperparámetros para Regresión Logística, Árbol de Decisión y Gradient Boosting, y calibración de umbral según capacidad operativa de recepción.
- Limpieza de archivos `.patch` temporales en la raíz del repositorio y actualización de atributos de fecha (`day_of_week`) en `ml/evaluar_30_reales.py`.

## [APF3 - v1] - 2026-11-19
### Agregado
- Microservicio FastAPI (`ml/api.py`) desplegado en Render con modelo Gradient Boosting (`apf3-g04-v1`, umbral `0.22`).
- Conector `web/src/services/prediccionNoShow.js` y vista operativa `web/src/features/recepcion/CitasPorRecordar.jsx`.

## [APF2] - 2026-10-28
### Agregado
- MVP web en React + Vite + Supabase con gestión de citas, check-in, membresías, control de aforo y regla heurística base de inasistencias.
