import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { validarPlan, generarMensajeReactivacion, MOTIVOS_VALIDOS } from './logica';
import { obtenerAnaliticaMLAdmin } from '../../services/prediccionNoShow';
import './estilos.css';

// 1. PANTALLA: PLANES Y MEMBRESÍAS (usa las tablas `planes` y `membresias` del contrato)
export function PantallaMembresias({ perfil }) {
  const [planes, setPlanes] = useState([]);
  const [membresias, setMembresias] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorForm, setErrorForm] = useState(null);
  const [nuevoPlan, setNuevoPlan] = useState({
    nombre: '',
    dias: 30,
    precio: ''
  });

  const esAdmin = !perfil || perfil.rol === 'administrador';

  const cargarDatos = async () => {
    setCargando(true);
    const [{ data: dataPlanes }, { data: dataMembresias }, { data: dataClientes }] = await Promise.all([
      supabase.from('planes').select('*'),
      supabase.from('membresias').select('*'),
      supabase.from('clientes').select('*')
    ]);
    const listaPlanes = dataPlanes || [];
    const listaClientes = dataClientes || [];
    setPlanes(listaPlanes);
    setMembresias(
      (dataMembresias || []).map((m) => ({
        ...m,
        cliente_nombre: listaClientes.find((c) => c.id_cliente === m.id_cliente)?.nombre || m.id_cliente,
        plan_nombre: listaPlanes.find((p) => p.id_plan === m.id_plan)?.nombre || m.id_plan
      }))
    );
    setCargando(false);
  };

  useEffect(() => {
    if (esAdmin) cargarDatos();
  }, [esAdmin]);

  if (!esAdmin) return <p className="vacio">Acceso denegado: solo el administrador.</p>;

  const handleCrearPlan = async (e) => {
    e.preventDefault();
    setErrorForm(null);

    const validacion = validarPlan(nuevoPlan);
    if (!validacion.esValido) {
      setErrorForm(validacion.errores.join(' '));
      return;
    }

    const payload = {
      id_plan: crypto.randomUUID(),
      nombre: nuevoPlan.nombre.trim(),
      dias: Number(nuevoPlan.dias),
      precio: Number(nuevoPlan.precio),
      activo: true
    };

    const { error } = await supabase.from('planes').insert(payload);
    if (error) {
      setErrorForm(error.message);
      return;
    }
    setNuevoPlan({ nombre: '', dias: 30, precio: '' });
    cargarDatos();
  };

  const handleToggleEstado = async (plan) => {
    await supabase.from('planes').update({ activo: !plan.activo }).eq('id_plan', plan.id_plan);
    cargarDatos();
  };

  return (
    <div className="adm-seccion">
      <div className="adm-header">
        <h2>Planes y Membresías</h2>
        <p>Configuración del catálogo de planes (`planes`) y consulta de membresías activas.</p>
      </div>

      <div className="adm-card">
        <h3>Nuevo Plan</h3>
        {errorForm && <div className="adm-alerta-error">{errorForm}</div>}
        <form onSubmit={handleCrearPlan} className="adm-form-grid">
          <div>
            <label htmlFor="adm-plan-nombre">Nombre del Plan</label>
            <input
              id="adm-plan-nombre"
              type="text"
              placeholder="Ej. Plan Trimestral"
              value={nuevoPlan.nombre}
              onChange={(e) => setNuevoPlan({ ...nuevoPlan, nombre: e.target.value })}
              required
            />
          </div>
          <div>
            <label htmlFor="adm-plan-dias">Duración (días)</label>
            <input
              id="adm-plan-dias"
              type="number"
              min="1"
              value={nuevoPlan.dias}
              onChange={(e) => setNuevoPlan({ ...nuevoPlan, dias: e.target.value })}
              required
            />
          </div>
          <div>
            <label htmlFor="adm-plan-precio">Precio (S/)</label>
            <input
              id="adm-plan-precio"
              type="number"
              step="0.5"
              placeholder="150.00"
              value={nuevoPlan.precio}
              onChange={(e) => setNuevoPlan({ ...nuevoPlan, precio: e.target.value })}
              required
            />
          </div>
          <div className="adm-form-accion">
            <button type="submit" className="adm-btn adm-btn-primario">Guardar Plan</button>
          </div>
        </form>
      </div>

      <div className="adm-card">
        <h3>Catálogo de Planes</h3>
        {cargando ? (
          <p>Cargando planes...</p>
        ) : (
          <div className="adm-tabla-wrap">
            <table className="adm-tabla">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Vigencia</th>
                  <th>Precio</th>
                  <th>Estado</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {planes.map((p) => (
                  <tr key={p.id_plan}>
                    <td><strong>{p.nombre}</strong></td>
                    <td>{p.dias} días</td>
                    <td>S/ {Number(p.precio).toFixed(2)}</td>
                    <td>
                      <span className={p.activo ? 'adm-badge-activo' : 'adm-badge-inactivo'}>
                        {p.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="adm-btn-sm"
                        onClick={() => handleToggleEstado(p)}
                      >
                        {p.activo ? 'Desactivar' : 'Activar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="adm-card">
        <h3>Membresías Registradas ({membresias.length})</h3>
        {membresias.length === 0 ? (
          <p>No hay membresías registradas todavía.</p>
        ) : (
          <div className="adm-tabla-wrap">
            <table className="adm-tabla">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Plan</th>
                  <th>Inicio</th>
                  <th>Fin</th>
                </tr>
              </thead>
              <tbody>
                {membresias.map((m) => (
                  <tr key={m.id_membresia}>
                    <td><strong>{m.cliente_nombre}</strong></td>
                    <td>{m.plan_nombre}</td>
                    <td>{m.inicio}</td>
                    <td>{m.fin}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// 2. PANTALLA: REACTIVACIÓN DE CLIENTES (usa RPCs oficiales `clientes_inactivos` y `registrar_motivo_ausencia`)
export function PantallaReactivacion({ perfil }) {
  const [inactivos, setInactivos] = useState([]);
  const [diasFiltro, setDiasFiltro] = useState(14);
  const [motivosSel, setMotivosSel] = useState({});
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState(null);

  const esAdmin = !perfil || perfil.rol === 'administrador';

  const cargarInactivos = async (dias = diasFiltro) => {
    setCargando(true);
    const { data, error } = await supabase.rpc('clientes_inactivos', { p_dias: Number(dias) });
    if (!error && data) {
      setInactivos(data);
    } else {
      setInactivos([]);
    }
    setCargando(false);
  };

  useEffect(() => {
    if (esAdmin) cargarInactivos(diasFiltro);
  }, [esAdmin, diasFiltro]);

  if (!esAdmin) return <p className="vacio">Acceso denegado: solo el administrador.</p>;

  const handleRegistrarMotivo = async (idCliente) => {
    const motivo = motivosSel[idCliente] || 'horario';
    const { error } = await supabase.rpc('registrar_motivo_ausencia', {
      p_id_cliente: idCliente,
      p_motivo: motivo
    });
    if (!error) {
      setAviso(`Motivo "${motivo}" guardado correctamente.`);
      cargarInactivos(diasFiltro);
    }
  };

  const handleContactarWhatsApp = (cliente) => {
    const mensaje = generarMensajeReactivacion(cliente);
    const tlfLimpio = (cliente.telefono || '').replace(/\D/g, '');
    const url = `https://api.whatsapp.com/send?phone=51${tlfLimpio}&text=${encodeURIComponent(mensaje)}`;
    window.open(url, '_blank');
  };

  return (
    <div className="adm-seccion">
      <div className="adm-header">
        <h2>Reactivación de Clientes Inactivos</h2>
        <p>Clientes activos con membresía vigente sin asistir y registro de motivos de ausencia.</p>
      </div>

      <div className="adm-card">
        <div className="adm-barra-filtro">
          <h3>Clientes Inactivos ({inactivos.length})</h3>
          <div className="adm-filtro-dias">
            <label htmlFor="adm-select-dias">Sin asistir hace:</label>
            <select
              id="adm-select-dias"
              value={diasFiltro}
              onChange={(e) => setDiasFiltro(Number(e.target.value))}
            >
              <option value={7}>7+ días</option>
              <option value={14}>14+ días</option>
              <option value={30}>30+ días</option>
            </select>
          </div>
        </div>

        {aviso && <div className="adm-alerta-ok">{aviso}</div>}

        {cargando ? (
          <p>Consultando clientes inactivos...</p>
        ) : inactivos.length === 0 ? (
          <p>No hay clientes con membresía vigente e inactividad mayor a {diasFiltro} días.</p>
        ) : (
          <div className="adm-tabla-wrap">
            <table className="adm-tabla">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Teléfono</th>
                  <th>Última Visita</th>
                  <th>Fin Membresía</th>
                  <th>Último Motivo</th>
                  <th>Registrar Motivo</th>
                  <th>Contacto</th>
                </tr>
              </thead>
              <tbody>
                {inactivos.map((c) => (
                  <tr key={c.id_cliente}>
                    <td><strong>{c.nombre}</strong></td>
                    <td>{c.telefono || '—'}</td>
                    <td>
                      <span className="adm-badge-alerta">
                        {c.dias_sin_asistir !== null ? `Hace ${c.dias_sin_asistir} días` : 'Nunca asistió'}
                      </span>
                    </td>
                    <td>{c.membresia_fin || '—'}</td>
                    <td>
                      {c.ultimo_motivo ? (
                        <span className="adm-badge-servicio">{c.ultimo_motivo}</span>
                      ) : (
                        'Sin registrar'
                      )}
                    </td>
                    <td>
                      <div className="adm-motivo-inline">
                        <select
                          aria-label={`Motivo de ${c.nombre}`}
                          value={motivosSel[c.id_cliente] || 'horario'}
                          onChange={(e) => setMotivosSel({ ...motivosSel, [c.id_cliente]: e.target.value })}
                        >
                          {MOTIVOS_VALIDOS.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="adm-btn-sm"
                          onClick={() => handleRegistrarMotivo(c.id_cliente)}
                        >
                          Guardar
                        </button>
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="adm-btn adm-btn-whatsapp"
                        onClick={() => handleContactarWhatsApp(c)}
                      >
                        WhatsApp
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// 3. PANTALLA: PERSONAL (lee `perfiles` de la base compartida y horarios de `sedes`)
export function PantallaPersonal({ perfil }) {
  const [personal, setPersonal] = useState([]);
  const [sedes, setSedes] = useState([]);
  const [cargando, setCargando] = useState(true);

  const esAdmin = !perfil || perfil.rol === 'administrador';

  useEffect(() => {
    async function cargar() {
      setCargando(true);
      const [{ data: dataPerfiles }, { data: dataSedes }] = await Promise.all([
        supabase.from('perfiles').select('*'),
        supabase.from('sedes').select('*')
      ]);
      setPersonal((dataPerfiles || []).filter((p) => p.rol === 'administrador' || p.rol === 'recepcionista'));
      setSedes(dataSedes || []);
      setCargando(false);
    }
    if (esAdmin) cargar();
  }, [esAdmin]);

  if (!esAdmin) return <p className="vacio">Acceso denegado: solo el administrador.</p>;

  return (
    <div className="adm-seccion">
      <div className="adm-header">
        <h2>Personal y Sedes</h2>
        <p>Equipo operativo con acceso al sistema y horarios activos por sede.</p>
      </div>

      <div className="adm-card">
        <h3>Equipo Operativo (`perfiles`)</h3>
        {cargando ? (
          <p>Cargando personal...</p>
        ) : (
          <div className="adm-tabla-wrap">
            <table className="adm-tabla">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Rol</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {personal.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.nombre}</strong></td>
                    <td><span className="adm-badge-servicio">{p.rol}</span></td>
                    <td><span className="adm-badge-activo">Activo</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="adm-card">
        <h3>Horarios de Sedes (`sedes`)</h3>
        <div className="adm-tabla-wrap">
          <table className="adm-tabla">
            <thead>
              <tr>
                <th>Sede</th>
                <th>Apertura</th>
                <th>Cierre</th>
              </tr>
            </thead>
            <tbody>
              {sedes.map((s) => (
                <tr key={s.sede}>
                  <td><strong>{s.sede}</strong></td>
                  <td>{s.abre}</td>
                  <td>{s.cierra}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// 4. PANTALLA: ANALÍTICA PREDICTIVA ML Y AUDITORÍA (PROY · Gradient Boosting v2 + K-Means)
export function PantallaAnaliticaML({ perfil }) {
  const [analitica, setAnalitica] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorML, setErrorML] = useState(null);

  const esAdmin = !perfil || perfil.rol === 'administrador';

  const cargarAnalitica = useCallback(async () => {
    try {
      setCargando(true);
      setErrorML(null);
      const data = await obtenerAnaliticaMLAdmin();
      setAnalitica(data);
    } catch (err) {
      setErrorML(err.message || 'No se pudo cargar la analítica predictiva ML.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (esAdmin) cargarAnalitica();
  }, [esAdmin, cargarAnalitica]);

  if (!esAdmin) return <p className="vacio">Acceso denegado: solo el administrador.</p>;

  const handleExportarAuditoria = () => {
    if (!analitica?.auditoria?.length) return;
    const blob = new Blob([JSON.stringify(analitica.auditoria, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `auditoria_ml_lacascada_${new Date().toISOString().slice(0, 10)}.json`;
    enlace.click();
    URL.revokeObjectURL(url);
  };

  const filasServicios = analitica
    ? [
        { key: 'sauna', nombre: 'Sauna', tarifa: 25, ...analitica.resumenServicios.sauna },
        { key: 'gimnasio', nombre: 'Gimnasio', tarifa: 15, ...analitica.resumenServicios.gimnasio }
      ]
    : [];

  const listaSegmentos = analitica ? Object.entries(analitica.conteoSegmentos || {}) : [];

  return (
    <div className="adm-seccion">
      <div className="adm-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2>Analítica Predictiva ML · No-Shows y Segmentación</h2>
          <p>
            Monitoreo ejecutivo de riesgo de inasistencia (Sauna y Gimnasio), ingresos en riesgo (S/),
            clústeres K-Means y registro de auditoría en vivo.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="adm-btn-sm" onClick={cargarAnalitica} disabled={cargando}>
            {cargando ? 'Calculando...' : 'Actualizar métricas ML'}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn-primario"
            onClick={handleExportarAuditoria}
            disabled={!analitica?.auditoria?.length}
          >
            Exportar Auditoría JSON ({analitica?.auditoria?.length || 0})
          </button>
        </div>
      </div>

      {errorML && <div className="adm-alerta-error">{errorML}</div>}

      {analitica?.modoRespaldoActivo && (
        <div
          style={{
            backgroundColor: '#fef3c7',
            border: '1px solid #f59e0b',
            color: '#92400e',
            borderRadius: '8px',
            padding: '10px 14px',
            marginBottom: '14px',
            fontSize: '0.9rem'
          }}
        >
          <strong>Degradación controlada activa:</strong> El servicio FastAPI externo no respondió a tiempo;
          las métricas se calcularon con la regla heurística de respaldo.
        </div>
      )}

      {cargando && !analitica ? (
        <div className="adm-card"><p>Procesando inferencias y segmentación K-Means...</p></div>
      ) : analitica ? (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '12px',
              marginBottom: '16px'
            }}
          >
            <div className="adm-card" style={{ marginBottom: 0 }}>
              <small style={{ color: '#64748b' }}>Citas pendientes evaluadas</small>
              <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{analitica.totalPendientes}</div>
            </div>
            <div className="adm-card" style={{ marginBottom: 0 }}>
              <small style={{ color: '#64748b' }}>Alertas de Riesgo Alto (≥ 25%)</small>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#b91c1c' }}>
                {analitica.totalAltoRiesgo}
              </div>
            </div>
            <div className="adm-card" style={{ marginBottom: 0 }}>
              <small style={{ color: '#64748b' }}>Ingresos en riesgo estimados</small>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#b45309' }}>
                S/ {analitica.totalIngresosRiesgo.toFixed(2)}
              </div>
            </div>
            <div className="adm-card" style={{ marginBottom: 0 }}>
              <small style={{ color: '#64748b' }}>Versión del modelo activo</small>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: '6px' }}>
                <code>{analitica.versionActiva}</code>
              </div>
            </div>
          </div>

          <div className="adm-card">
            <h3>Comparativa por Servicio (Sauna vs. Gimnasio)</h3>
            <div className="adm-tabla-wrap">
              <table className="adm-tabla">
                <thead>
                  <tr>
                    <th>Servicio</th>
                    <th>Tarifa ref.</th>
                    <th>Pendientes</th>
                    <th>Riesgo Alto</th>
                    <th>% Riesgo</th>
                    <th>Ingresos en Riesgo</th>
                  </tr>
                </thead>
                <tbody>
                  {filasServicios.map((s) => {
                    const pct = s.total > 0 ? ((s.altoRiesgo / s.total) * 100).toFixed(1) : '0.0';
                    return (
                      <tr key={s.key}>
                        <td><strong>{s.nombre}</strong></td>
                        <td>S/ {s.tarifa.toFixed(2)}</td>
                        <td>{s.total}</td>
                        <td><span className="adm-badge-alerta">{s.altoRiesgo}</span></td>
                        <td>{pct}%</td>
                        <td><strong>S/ {s.ingresosEnRiesgo.toFixed(2)}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="adm-card">
            <h3>Segmentación de Clientes (Clustering K-Means · k=3)</h3>
            {listaSegmentos.length === 0 ? (
              <p>No hay citas pendientes para segmentar en este momento.</p>
            ) : (
              <div className="adm-tabla-wrap">
                <table className="adm-tabla">
                  <thead>
                    <tr>
                      <th>Perfil de Clúster (K-Means)</th>
                      <th>Citas Asignadas</th>
                      <th>Estrategia Operativa Recomendada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaSegmentos.map(([perfilKm, cantidad]) => (
                      <tr key={perfilKm}>
                        <td><span className="adm-badge-servicio">{perfilKm}</span></td>
                        <td><strong>{cantidad}</strong></td>
                        <td>
                          {perfilKm.includes('riesgo')
                            ? 'Confirmación obligatoria vía WhatsApp 12 h antes del turno.'
                            : perfilKm.includes('Sauna')
                            ? 'Recordatorio preventivo para turnos nocturnos y fines de semana.'
                            : 'Fidelización y control estándar de asistencia.'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="adm-card">
            <h3>Registro de Auditoría ML en Vivo (Últimas {Math.min(analitica.auditoria.length, 15)} inferencias)</h3>
            <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '10px' }}>
              Trazabilidad anonimizada (Ley N.° 29733): entrada, probabilidad, umbral, decisión, segmento y versión.
            </p>
            {analitica.auditoria.length === 0 ? (
              <p>Aún no hay inferencias registradas en esta sesión.</p>
            ) : (
              <div className="adm-tabla-wrap">
                <table className="adm-tabla">
                  <thead>
                    <tr>
                      <th>Fecha / Hora</th>
                      <th>ID Cita</th>
                      <th>Servicio · Sede</th>
                      <th>Probabilidad</th>
                      <th>Decisión</th>
                      <th>Segmento K-Means</th>
                      <th>Versión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analitica.auditoria.slice(0, 15).map((reg) => (
                      <tr key={reg.id_auditoria}>
                        <td>{new Date(reg.fecha_hora_prediccion).toLocaleString('es-PE')}</td>
                        <td><code>{String(reg.id_cita).slice(0, 12)}</code></td>
                        <td>{String(reg.servicio).toUpperCase()} · {reg.sede}</td>
                        <td><strong>{(Number(reg.prob_no_show) * 100).toFixed(1)}%</strong></td>
                        <td>
                          <span className={reg.nivel_riesgo === 'alto' ? 'adm-badge-alerta' : 'adm-badge-activo'}>
                            {reg.nivel_riesgo === 'alto' ? 'ALTO (1)' : 'BAJO (0)'}
                          </span>
                        </td>
                        <td>{reg.segmento_cliente}</td>
                        <td><code>{reg.version_modelo}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}