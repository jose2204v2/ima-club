import { headers } from 'next/headers';
import { verificarAccesoRuta } from '@/app/actions/sesion';
import { CABECERA_RUTA, esRutaFichaVip } from '@/utils/sesion';

/**
 * Guard de servidor (v3 §3.2–§3.3): la flota es solo de armadores.
 *
 * Excepción Brief v1.0: la ficha PDF white-label vive en
 * `/dashboard/boats/<id>/ficha-vip` pero pertenece a la agencia VIP (y al admin
 * como vista previa), no al armador. En esa ruta el guard de flota no aplica;
 * la propia página valida `puedeVerFichaVip()` en servidor.
 */
export default async function BoatsLayout({ children }: { children: React.ReactNode }) {
  const ruta = (await headers()).get(CABECERA_RUTA);
  if (!ruta || !esRutaFichaVip(ruta)) {
    await verificarAccesoRuta('/dashboard/boats');
  }
  return <>{children}</>;
}
