/**
 * Scroll vertical seguro para tutoriales y auto-enfoques.
 *
 * Problema que evita: el scroll nativo con alineación inline («center») desplaza
 * también **todos los ancestros** con `overflow-x-auto`/recorte oculto
 * (tablas, carriles de pestañas, el contenedor de contenido del dashboard…),
 * lo que rompe el formato y hace que la pantalla salte en horizontal al abrir
 * un tutorial o enfocar un elemento.
 *
 * Aquí solo se mueve el desplazamiento **vertical**:
 *  1. Si el elemento vive dentro de un ancestro scrolleable en vertical (en el
 *     dashboard, el contenedor `[data-tour="contenido"]` de `DashboardShell`,
 *     porque `window` no scrollea: la raíz es `h-screen` con recorte), se centra
 *     verticalmente **solo ese** contenedor con `scrollTo({ top })`.
 *  2. Si no hay ancestro scrolleable, se centra sobre `window`.
 *
 * Jamás se toca `scrollLeft` ni se desplaza ningún contenedor horizontal, y
 * jamás se modifican estilos o clases del elemento enfocado.
 */

/** ¿El estilo computado hace que el ancestro sea scrolleable en vertical? */
function esScrolleableVertical(el: Element): boolean {
  const estilo = window.getComputedStyle(el);
  const overflowY = estilo.overflowY;
  return (
    (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
    el.scrollHeight > el.clientHeight + 1
  );
}

/** Ancestro scrolleable en vertical más cercano (sin salir del elemento dado). */
function ancestroScrolleable(el: Element): HTMLElement | null {
  let nodo: Element | null = el.parentElement;
  while (nodo && nodo !== document.body && nodo !== document.documentElement) {
    if (nodo instanceof HTMLElement && esScrolleableVertical(nodo)) return nodo;
    nodo = nodo.parentElement;
  }
  return null;
}

/**
 * Centra verticalmente `el` en su contenedor scrolleable (o en `window` si no
 * tiene) con scroll suave. No altera el desplazamiento horizontal de nada.
 */
export function desplazarVerticalSuave(el: Element): void {
  if (typeof window === "undefined") return;
  const rect = el.getBoundingClientRect();
  const contenedor = ancestroScrolleable(el);

  if (contenedor) {
    const rectContenedor = contenedor.getBoundingClientRect();
    // Distancia vertical del elemento respecto al origen visible del
    // contenedor, más lo ya desplazado dentro de él: posición absoluta del
    // elemento en el contenido scrolleable.
    const topEnContenido = rect.top - rectContenedor.top + contenedor.scrollTop;
    const destino = Math.max(
      0,
      topEnContenido - (contenedor.clientHeight - rect.height) / 2,
    );
    contenedor.scrollTo({ top: destino, behavior: "smooth" });
    return;
  }

  // Sin ancestro scrolleable: solo `window`, solo vertical (sin `left`).
  window.scrollTo({
    top: Math.max(
      0,
      rect.top + window.scrollY - (window.innerHeight - rect.height) / 2,
    ),
    behavior: "smooth",
  });
}

/**
 * Lleva al fondo un contenedor de mensajes/chat sin scroll nativo:
 * desplaza solo la vertical de ese contenedor, nunca la horizontal.
 */
export function desplazarAlFinalVertical(contenedor: HTMLElement | null): void {
  if (!contenedor) return;
  contenedor.scrollTo({
    top: contenedor.scrollHeight,
    behavior: "smooth",
  });
}
