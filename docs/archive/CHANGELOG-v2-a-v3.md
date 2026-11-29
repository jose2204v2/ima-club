# CHANGELOG — De v2.0 (23/10/2026) a v3.0 (13/11/2026)

> **Uso:** este archivo existe SOLO para evitar que la IA implemente algo
> según la v2.0 cuando la v3.0 ya lo cambió. No es una fuente de verdad.
> La fuente de verdad es `Boating-Ibiza-Especificacion-Funcional-v3.md`.

## Cambios arquitectónicos mayores

1. **Dos negocios separados.** v2.0 mezclaba IMA Club y la plataforma como
   un único ente ("IMA Club será la propietaria del sistema"). v3.0 los separa:
   **Boating Ibiza** es la plataforma SaaS; **IMA Club** es una agencia más
   (la primera y principal) que opera dentro de ella.

2. **Stripe Connect en lugar de Stripe Checkout.** v2.0 usaba Stripe Checkout
   genérico con webhooks. v3.0 usa **Stripe Connect con *direct charges***:
   cada empresa cobra en su propia cuenta; la plataforma retiene su parte vía
   `application_fee_amount`. La plataforma **nunca custodia dinero de terceros**.

3. **Tasa de 20 €.** v2.0 la registraba como ingreso de IMA Club. v3.0 la
   registra como ingreso de **Boating Ibiza** y se aplica a **todas** las
   reservas (con agencia, directas y productos propios de agencia).

4. **Roles.** v2.0 tenía 6 roles fijos. v3.0 añade:
   - **Proveedor de servicios** (publica extras, paga comisión a la plataforma).
   - **Trabajadores con permisos activables** por persona (el puesto solo da
     una plantilla; cada empresa activa/desactiva permisos sueltos).
   - **Relación N:M usuario–empresa** (base de freelance multiempresa).

5. **TBC configurable.** v2.0 fijaba 30 min. v3.0: la duración la configura
   **cada armador** (`config_armador.minutos_tbc`).

6. **Extras como producto de proveedor.** v2.0 los listaba como servicios
   sueltos. v3.0: los publican **proveedores de servicios** (y armadores),
   pagan **comisión a la plataforma** (`config_plataforma.pct_comision_extras`)
   como *application fee*, y se pueden limitar a barcos/puertos concretos.

7. **Productos propios de agencia.** No existen en v2.0. En v3.0 son villas,
   packs y otros servicios **visibles solo para la agencia** que los crea.
   IMA Club los usará para sus villas y packs.

8. **Cancelaciones.** v2.0 no las definía. v3.0: política **configurable por
   empresa** (tramos de días → % reembolso, causas de fuerza mayor, texto legal
   aceptado por el cliente). **Si cancela el armador → reembolso íntegro
   incluidos los 20 €** (`refund_application_fee = true`).

9. **Propinas.** v2.0: solo registro del capitán. v3.0: efectivo privado
   (solo el capitán las ve) + **QR/link del método de cobro del propio capitán**
   para tarjeta (la plataforma no procesa ese dinero).

10. **Idiomas.** v2.0: ES/EN/FR/IT. v3.0: **inglés** para el cliente final;
    interfaz interna ES/EN. El resto de idiomas, más adelante.

11. **Contacto del capitán.** v3.0 añade explícitamente: el teléfono del
    capitán **nunca** se muestra al cliente ni a la agencia.

## Lo que v2.0 tiene y v3.0 NO repite (pero sigue siendo válido)

- **Visión "cerebro del negocio"** (§6 de v2.0): IMA Club como centro
  comercial, de contenido, financiero y operativo. Es la intención de producto
  a medio plazo, no contradice v3.0.
- **Descripción detallada de los 6 agentes de IA** (§6 bis de v2.0): comercial,
  conversión, contenido, analista, operaciones, financiero. v3.0 solo los
  menciona en §12; el detalle de v2.0 sigue siendo la mejor referencia para
  Fase 4.
- **Lista explícita de los 8 barcos iniciales de Marc**: Bitpi, Thunder, Sole,
  Scan F35, Saxdor Blue, Saxdor GTS, FIM, De Antonio (también está en v3.0 §4,
  nota 5).
- **Plazo y coste orientativos**: 6–10 semanas MVP interno, 12 semanas máximo
  primera versión operativa. v3.0 §16 los mantiene idénticos.

## Regla final

Si en algún momento dudas qué versión manda en un punto concreto:
**abre v3.0 §0 ("Qué cambia respecto a la v2.0")**. Es la tabla oficial de
diferencias y siempre gana.