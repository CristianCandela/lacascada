import { supabase } from "../lib/supabase";

const ENV_API_URL = (import.meta.env.VITE_API_NOSHOW_URL || "").replace(/\/+$/, "");
const ES_LOCALHOST =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

const API_PREDICCION_URL = ENV_API_URL || (ES_LOCALHOST ? "http://127.0.0.1:8000" : "");
const STORAGE_AUDITORIA_KEY = "lacascada_auditoria_ml_v2";
const TIMEOUT_ML_MS = 5000;

// Tarifas referenciales por sesión (S/) para estimar ingresos en riesgo en Administración
const TARIFA_REFERENCIAL_SOLES = {
  sauna: 25,
  gimnasio: 15,
};

/**
 * Construye el payload JSON anonimizado (Ley N.° 29733) que espera `/predecir`.
 */
export function mapearCitaParaModelo(cita, historialCliente = { citas_cerradas: 0, no_shows: 0 }) {
  const servicio = String(cita.servicio || "sauna").toLowerCase().trim();
  const citasCerradas = Number(historialCliente?.citas_cerradas ?? 0);
  const noShows = Number(historialCliente?.no_shows ?? 0);

  return {
    id_cita: cita.id_cita,
    id_cliente: cita.id_cliente,
    servicio,
    sede: cita.sede,
    fecha_hora_cita: cita.fecha_hora_cita,
    fecha_hora_registro: cita.fecha_hora_registro,
    recordatorio_enviado_en: cita.recordatorio_enviado_en || null,
    confirmada_en: cita.confirmada_en || null,
    historial_30d: {
      citas_cerradas: citasCerradas,
      no_shows: noShows,
    },
    tiene_membresia_activa: servicio === "gimnasio" || citasCerradas > 0 ? 1 : 0,
    antiguedad_membresia_dias: servicio === "gimnasio" || citasCerradas > 0 ? citasCerradas * 12 + 15 : -1,
  };
}

/**
 * Regla heurística de contingencia (degradación controlada si Render/FastAPI no responde).
 */
function predecirConReglaRespaldo(payload, motivo = "Servicio ML no disponible") {
  const n = Number(payload?.historial_30d?.citas_cerradas ?? 0);
  const ns = Number(payload?.historial_30d?.no_shows ?? 0);
  const tasa = n > 0 ? ns / n : 0;
  const sinConfirmar = !payload.confirmada_en;
  const esSauna = payload.servicio === "sauna";

  const riesgoAlto = (tasa >= 0.3 && n >= 2) || (esSauna && sinConfirmar && n === 0);
  const probEstimada = riesgoAlto ? Math.max(0.32, Number(tasa.toFixed(4))) : 0.14;

  return {
    id_cita: payload.id_cita,
    prob_no_show: probEstimada,
    umbral: 0.25,
    pred_no_show: riesgoAlto ? 1 : 0,
    nivel_riesgo: riesgoAlto ? "alto" : "bajo",
    segmento_cliente: esSauna ? "Usuario puntual de Sauna (respaldo)" : "Socio habitual de Gimnasio (respaldo)",
    accion_sugerida: riesgoAlto
      ? "Enviar recordatorio por WhatsApp (wa.me) y confirmar cupo (regla de respaldo activa)"
      : "Sin acción adicional",
    version_modelo: "regla-respaldo-mvp",
    fecha_version: "2026-11-30",
    modo_respaldo: true,
    motivo_respaldo: motivo,
  };
}

function leerAuditoriaLocal() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_AUDITORIA_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function generarIdAuditoria() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Registra cada predicción en Supabase (`auditoria_predicciones_ml`) y mantiene
 * respaldo en `localStorage` para el modo mock o sin conexión.
 */
async function registrarAuditoriaML(payloads, predicciones) {
  if (typeof window === "undefined") return;
  try {
    const actuales = leerAuditoriaLocal();
    const ahoraIso = new Date().toISOString();
    const mapaPayload = new Map(payloads.map((p) => [p.id_cita, p]));

    const nuevos = predicciones
      .map((pred) => {
        const entrada = mapaPayload.get(pred.id_cita) || {};
        // Evita duplicar la misma cita con misma versión y probabilidad en menos de 2 minutos
        const reciente = actuales.find(
          (item) =>
            item.id_cita === pred.id_cita &&
            item.version_modelo === pred.version_modelo &&
            Number(item.prob_no_show) === Number(pred.prob_no_show) &&
            Math.abs(new Date(ahoraIso) - new Date(item.fecha_hora_prediccion)) < 120000
        );
        if (reciente) return null;

        return {
          id_auditoria: generarIdAuditoria(),
          id_cita: String(pred.id_cita),
          servicio: String(entrada.servicio || "sauna").toLowerCase().includes("gim")
            ? "gimnasio"
            : "sauna",
          sede: entrada.sede || "Túpac Amaru",
          entrada,
          prob_no_show: Number(pred.prob_no_show ?? 0),
          umbral: Number(pred.umbral ?? 0.25),
          pred_no_show: Number(pred.pred_no_show ?? 0),
          nivel_riesgo: pred.nivel_riesgo === "alto" ? "alto" : "bajo",
          segmento_cliente: pred.segmento_cliente || "Sin segmentar",
          version_modelo: pred.version_modelo || "apf3-g04-v2",
          modo_respaldo: Boolean(pred.modo_respaldo),
          fecha_hora_prediccion: ahoraIso,
        };
      })
      .filter(Boolean);

    if (nuevos.length === 0) return;

    const consolidado = [...nuevos, ...actuales].slice(0, 250);
    window.localStorage.setItem(STORAGE_AUDITORIA_KEY, JSON.stringify(consolidado));

    if (import.meta.env.VITE_MODO_MOCK !== "true") {
      await supabase.from("auditoria_predicciones_ml").insert(nuevos);
    }
  } catch {
    // Si está en modo mock o sin conexión a BD, conserva el respaldo local sin bloquear el flujo
  }
}

export async function obtenerAuditoriaML() {
  const local = leerAuditoriaLocal();
  if (import.meta.env.VITE_MODO_MOCK === "true") {
    return local;
  }

  try {
    const { data, error } = await supabase
      .from("auditoria_predicciones_ml")
      .select("*")
      .order("fecha_hora_prediccion", { ascending: false })
      .limit(100);

    if (!error && Array.isArray(data) && data.length > 0) {
      return data;
    }
  } catch {
    // Fallback a localStorage si no hay sesión/red o la consulta no devuelve filas
  }

  return local;
}

/**
 * Lee citas pendientes futuras (Sauna y Gimnasio), consulta historial,
 * invoca FastAPI (`apf3-g04-v2` + K-Means) con degradación controlada
 * y devuelve la lista ordenada de mayor a menor riesgo.
 */
export async function obtenerCitasPriorizadas() {
  const { data: citas, error: errCitas } = await supabase
    .from("citas")
    .select(`
      id_cita,
      id_cliente,
      servicio,
      sede,
      fecha_hora_cita,
      fecha_hora_registro,
      recordatorio_enviado_en,
      confirmada_en,
      estado_asistencia,
      clientes ( nombre, telefono )
    `)
    .eq("estado_asistencia", "pendiente")
    .order("fecha_hora_cita", { ascending: true });

  if (errCitas) throw errCitas;
  if (!citas || citas.length === 0) return [];

  const idsClientes = [...new Set(citas.map((c) => c.id_cliente))];
  let mapaHistorial = new Map();

  try {
    const { data: riesgos, error: errRiesgo } = await supabase.rpc("riesgo_clientes", { p_ids: idsClientes });
    if (!errRiesgo && Array.isArray(riesgos)) {
      mapaHistorial = new Map(
        riesgos.map((r) => [
          r.id_cliente,
          { citas_cerradas: r.total, no_shows: r.no_asistio },
        ])
      );
    }
  } catch {
    // En modo mock o si RPC no responde, continúa con historial en 0
  }

  const payloads = citas.map((c) =>
    mapearCitaParaModelo(c, mapaHistorial.get(c.id_cliente))
  );

  let predicciones = [];

  if (!API_PREDICCION_URL) {
    predicciones = payloads.map((p) =>
      predecirConReglaRespaldo(p, "Variable VITE_API_NOSHOW_URL no configurada")
    );
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_ML_MS);

    try {
      const resp = await fetch(`${API_PREDICCION_URL}/predecir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!resp.ok) {
        const detalle = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status}${detalle ? `: ${detalle}` : ""}`);
      }

      const data = await resp.json();
      predicciones = (Array.isArray(data) ? data : [data]).map((item) => ({
        ...item,
        modo_respaldo: false,
        motivo_respaldo: null,
      }));
    } catch (err) {
      clearTimeout(timer);
      const motivo =
        err?.name === "AbortError"
          ? "Tiempo de espera agotado (>5 s) al conectar con el servidor ML"
          : `Fallo de conexión con el servidor ML (${err?.message || "red"})`;
      predicciones = payloads.map((p) => predecirConReglaRespaldo(p, motivo));
    }
  }

  await registrarAuditoriaML(payloads, predicciones);

  const mapaPred = new Map(predicciones.map((p) => [p.id_cita, p]));

  return citas
    .map((cita) => ({
      ...cita,
      historial_30d: mapaHistorial.get(cita.id_cliente) || { citas_cerradas: 0, no_shows: 0 },
      prediccion: mapaPred.get(cita.id_cita),
    }))
    .sort((a, b) => (b.prediccion?.prob_no_show ?? 0) - (a.prediccion?.prob_no_show ?? 0));
}

/**
 * Genera el resumen ejecutivo de ML para el panel de Administración (Sauna + Gimnasio,
 * ingresos en riesgo en S/, clústeres K-Means y auditoría en vivo).
 */
export async function obtenerAnaliticaMLAdmin() {
  const citasEvaluadas = await obtenerCitasPriorizadas();
  const auditoria = await obtenerAuditoriaML();

  const resumenServicios = {
    sauna: { total: 0, altoRiesgo: 0, ingresosEnRiesgo: 0 },
    gimnasio: { total: 0, altoRiesgo: 0, ingresosEnRiesgo: 0 },
  };

  const conteoSegmentos = {};

  for (const item of citasEvaluadas) {
    const srv = String(item.servicio || "sauna").toLowerCase().includes("gim") ? "gimnasio" : "sauna";
    const pred = item.prediccion || {};
    const esAlto = pred.nivel_riesgo === "alto" || pred.pred_no_show === 1;

    resumenServicios[srv].total += 1;
    if (esAlto) {
      resumenServicios[srv].altoRiesgo += 1;
      resumenServicios[srv].ingresosEnRiesgo += TARIFA_REFERENCIAL_SOLES[srv] || 20;
    }

    const seg = pred.segmento_cliente || "Sin segmentar";
    conteoSegmentos[seg] = (conteoSegmentos[seg] || 0) + 1;
  }

  const totalPendientes = citasEvaluadas.length;
  const totalAltoRiesgo = resumenServicios.sauna.altoRiesgo + resumenServicios.gimnasio.altoRiesgo;
  const totalIngresosRiesgo =
    resumenServicios.sauna.ingresosEnRiesgo + resumenServicios.gimnasio.ingresosEnRiesgo;

  const modoRespaldoActivo = citasEvaluadas.some((c) => c.prediccion?.modo_respaldo);
  const versionActiva =
    citasEvaluadas[0]?.prediccion?.version_modelo ||
    auditoria[0]?.version_modelo ||
    "apf3-g04-v2";

  return {
    totalPendientes,
    totalAltoRiesgo,
    totalIngresosRiesgo,
    resumenServicios,
    conteoSegmentos,
    modoRespaldoActivo,
    versionActiva,
    citasEvaluadas,
    auditoria,
  };
}

export async function marcarRecordatorioEnviado(idCita) {
  const { error } = await supabase
    .from("citas")
    .update({ recordatorio_enviado_en: new Date().toISOString() })
    .eq("id_cita", idCita);
  if (error) throw error;
}

export async function marcarCitaConfirmada(idCita) {
  const { error } = await supabase
    .from("citas")
    .update({ confirmada_en: new Date().toISOString() })
    .eq("id_cita", idCita);
  if (error) throw error;
}

export async function cerrarAsistenciaCita(idCita, nuevoEstado) {
  const { error } = await supabase
    .from("citas")
    .update({
      estado_asistencia: nuevoEstado,
      marcada_en: new Date().toISOString(),
    })
    .eq("id_cita", idCita);
  if (error) throw error;
}