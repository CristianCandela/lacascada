// Dueño: Dennis (rol administrador). Aquí se declaran las pantallas de administración.
import PanelNoShows from '../../components/PanelNoShows';
import Bitacora from '../../components/Bitacora';
import Ingresos from './Ingresos';
import {
  PantallaAnaliticaML,
  PantallaMembresias,
  PantallaPersonal,
  PantallaReactivacion,
} from './PantallasAdmin';

const PERSONAL = ['recepcionista', 'administrador'];

// admin: true muestra la insignia "Admin". Los componentes validan el rol y muestran "Acceso denegado".
export const modulos = [
  { id: 'ingresos', texto: 'Ingresos', icono: 'grafico', roles: PERSONAL, admin: true, Componente: Ingresos },
  { id: 'panel', texto: 'Panel de no-shows', icono: 'grafico', roles: PERSONAL, admin: true, Componente: PanelNoShows },
  { id: 'analitica-ml', texto: 'Analítica ML', icono: 'grafico', roles: PERSONAL, admin: true, Componente: PantallaAnaliticaML },
  { id: 'membresias', texto: 'Planes y membresías', icono: 'agenda', roles: PERSONAL, admin: true, Componente: PantallaMembresias },
  { id: 'reactivacion', texto: 'Reactivación', icono: 'alerta', roles: PERSONAL, admin: true, Componente: PantallaReactivacion },
  { id: 'personal', texto: 'Personal', icono: 'usuario', roles: PERSONAL, admin: true, Componente: PantallaPersonal },
  { id: 'trazabilidad', texto: 'Trazabilidad', icono: 'escudo', roles: PERSONAL, admin: true, Componente: Bitacora }
];