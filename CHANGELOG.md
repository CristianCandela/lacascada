# Registro de Cambios (CHANGELOG) — Sauna y Gimnasio La Cascada

## [PROY - v2] - 2026-11-30
### Agregado
- Reentrenamiento del modelo Gradient Boosting (`apf3-g04-v2`) incorporando variables de membresía activa, antigüedad de membresía y turnos nocturnos de sauna.
- Validación externa sobre registros reales anonimizados de *La Cascada* (`origen = real`, Ley N.° 29733).
- Modelo no supervisado **K-Means Clustering** (`modelo_clustering.joblib`) para segmentación operativa de socios (Sesión 16).
- Tabla de auditoría `public.predicciones_ml` en Supabase para registrar entrada, salida, probabilidad, versión del modelo y fecha/hora de cada inferencia.
- Sección **Analítica Predictiva ML** en Administración (`PantallasAdmin.jsx`) con métricas de Sauna y Gimnasio, ingresos en riesgo (S/) y log de auditoría en vivo.
- Degradación controlada con timeout (`AbortController` 5 s) y regla heurística de respaldo en `prediccionNoShow.js` y `CitasPorRecordar.jsx`.

### Corregido
- Unificación de separador decimal (`.`) entre Google Colab, `predecir.py`, `api.py` y `ejemplo_salida.json`.
- Declaración explícita de grillas de hiperparámetros para Regresión Logística, Árbol de Decisión y Gradient Boosting, y calibración de umbral según capacidad operativa de recepción.
- Limpieza de archivos `.patch` temporales en la raíz del repositorio.

## [APF3 - v1] - 2026-11-19
### Agregado
- Microservicio FastAPI (`ml/api.py`) desplegado en Render con modelo Gradient Boosting (`apf3-g04-v1`, umbral `0.22`).
- Conector `web/src/services/prediccionNoShow.js` y vista operativa `web/src/features/recepcion/CitasPorRecordar.jsx`.

## [APF2] - 2026-10-28
### Agregado
- MVP web en React + Vite + Supabase con gestión de citas, check-in, membresías, control de aforo y regla heurística base de inasistencias.
