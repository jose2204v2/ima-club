## 1. Qué es este proyecto

**Boating Ibiza** es una plataforma SaaS náutica multiempresa (multi-tenant)
para la gestión de reservas de barcos, agencias, armadores, proveedores de
servicios y personal de operación. IMA Club es la agencia principal y primer
usuario real, pero es solo una agencia más dentro de la plataforma.

### Documentos del proyecto y jerarquía

| Documento | Estado | Uso |
|---|---|---|
| `docs/Boating-Ibiza-Especificacion-Funcional-v3.md` | ✅ **CANÓNICO** | **Fuente de verdad única.** Implementar siempre desde aquí. |
| `docs/archive/Boating-Ibiza-Resumen-Maestro-v2.md` | 🔴 OBSOLETO | Solo referencia histórica y de detalle. **NO implementar desde él.** Ver `CHANGELOG-v2-a-v3.md` para contradicciones. |
| `docs/archive/CHANGELOG-v2-a-v3.md` | Referencia | Lista de las diferencias clave entre v2 y v3. Consúltalo si dudas de qué versión manda en algún punto. |

**Regla para la IA:** si hay contradicción entre v2 y v3, **siempre gana v3**.
Si detectas que una petición mía se apoya en algo de v2 que v3 corrigió,
avísame antes de implementar.
La **página de pago única** muestra todas las líneas (barco, tarifa de agencia,
extras, tasa de 20 €) con el destinatario de cada una, aunque técnicamente
sean varios cargos de Stripe. Detalle completo en §5 y §6 de la especificación.

---

## 6. Estado actual del desarrollo

> **⚠️ ACTUALIZA ESTA SECCIÓN TÚ MISMO** cada vez que cierres un bloque de
> trabajo. La IA la usará para saber qué ya está hecho y qué no.

### 6.1 Fase actual
- [x] **Fase 0 — Preparación (cuentas, modelo de datos, RLS, wireframes)** —
      **completada** (2026-11-28): modelo de datos v3 §4 cerrado con la
      migración `0004`, RLS estricto verificado, `app/` sincronizada y pantallas
      del dashboard + portal de cliente maquetadas. La vista capitán móvil y la
      página de pago única pasan a Fase 1/2 como implementación real.
- [x] **Fase 1 — Núcleo (empresas, permisos, barcos, disponibilidad, TBC,
      propuestas, reservas, pago único con Stripe Connect)** — **implementación
      completada** (2026-11-28): acuerdo, motor TBC, portal server-side, pago
      único y comisiones. La verificación E2E del criterio de §13 requiere
      cargar las claves de Stripe de test en el entorno (ver §6.4).
- [x] **Fase 2 — Operación (emails, QR, saldo, extras, trabajadores, comisiones,
      cancelaciones, productos de agencia)** — **completada** (2026-11-29):
      asignación de trabajadores sin solapes (`0009`), operación diaria y vista
      capitán; interfaz y menú por tipo de empresa; comisiones en 2 pasos y
      cancelaciones con reembolsos Stripe (`0010`/`0011`); email de confirmación
      con QR de embarque (`0012`/`0013`); extras por proveedor, políticas de
      cancelación en UI y alta de documentación/días libres. Ver §6.4 para la
      verificación del piloto.
- [x] **Fase 3 — Piloto (IMA Club + Marc)** — **completada** (2026-12-01):
      `pg_cron` con el job `liberar-tbc-expirados-cada-minuto` (`0018`), franjas
      horarias por armador con RLS para agencias con acuerdo (`0019`), pago atómico
      de la propuesta (`0020`: la reserva nace **confirmada** solo después del
      cobro), hardening de seguridad (protección de rutas por rol en servidor,
      rate limiting por IP/propuesta y cabeceras HTTP) y rediseño visual
      "Superyacht Charter". La verificación E2E del piloto queda descrita en §6.4.
- [x] **Fase 4 — Escala y autoservicio** — **completada** (2026-12-06): panel admin
      sin-SQL (empresas, usuarios/membresías, acuerdos y parámetros), alta de
      colaboradores por el coordinador, guía interactiva por rol, ajuste
      responsive y **motor de automatizaciones ARM** (`0021`: alertas
      operativas cada 15 min, cron de emails 24 h e incidencias con enrutamiento
      automático). Añadidos después el embudo público de captación con teléfonos
      internacionales, la **tasa de plataforma configurable en monto fijo (€) o
      porcentaje (%)** (`0022`) y el cierre de experiencia de usuario: **vista
      Itinerario estilo Google Calendar** (`Lista` ↔ `Calendario` con mes/semana)
      en Reservas, Operación y Vista Capitán, **tour interactivo con spotlight**
      sobre los botones reales del shell y **soporte 3D Secure** en el cobro con
      tarjeta. La plataforma queda **lista para el paso a Producción (*Live
      Mode*)**; quedan como deuda menor la CSP con nonces, el rate limiting en
      almacén compartido y la migración del resto de pantallas internas al tema
      luminoso (ver §6.2 y §6.6).
- [x] **Fase 5 — Multimedia profesional, avatares y propuesta personalizada** —
      **completada** (2026-12-07): migración `0023` con Storage `barcos-media` y
      `avatares` (lectura pública y escritura/borrado por carpeta propia),
      `usuarios.avatar_url`, galería `barcos.imagenes` en `text[]` y
      `barcos.experiencias` jsonb; tarjeta «Mi Perfil y Foto» en Configuración con
      avatar real en el shell y en Trabajadores; gestor *drag & drop* de fotos
      (portada, orden, borrado) y experiencias a bordo en Flota; carrusel
      automático con *crossfade* (4,5 s, pausa al pasar el ratón, controles y
      miniaturas) más la tarjeta editorial del asesor en el portal del cliente y
      la foto del barco en el pase de embarque. El tour interactivo se reabre
      siempre desde el botón «Guía interactiva» de la cabecera y tiene fallback
      centrado para pasos sin objetivo visible. Detalle en §6.2.
- [x] **Fase 6 — Elevación visual y coreografía de animaciones** — **completada**
      (2026-12-07): primitivas de animación reutilizables (`PageTransition`,
      `StaggerGrid`/`StaggerItem`, `AnimatedNumber`, `LuxuryModalWrapper`) con
      `app/dashboard/template.tsx` para que **cada sección** entre con transición
      cinematográfica, píldora deslizante (`layoutId="sidebar-active-pill"`) y
      breadcrumb dinámico en la cabecera, capa de utilidades de lujo en
      `globals.css` (cristal esmerilado, sombras multicapa, botones, badges con
      punto luminoso y tablas) y migración de las pantallas internas al tema
      luminoso. Detalle en §6.2.
- [x] **Fase 7 — Mejoras de negocio** — **completada** (2026-12-10), con sus tres
      bloques entregados:
      - **Bloque 1** (`0024`): `barcos.ficha_pdf_url`,
        `empresas.whatsapp_comercial`/`plantilla_bienvenida_lead`, la tabla
        `barco_media_agencia` (RLS por `private.es_miembro`) y el bucket
        `barcos-docs` (PDF 10 MB); ficha técnica PDF en Flota, modal
        «Personalizar presentación de flota» para la agencia, WhatsApp comercial en
        Configuración y portal del cliente con galería combinada, descarga de la
        ficha y **WhatsApp Directo** en lugar del chat interno.
      - **Bloque 2** (`0025`): `incidencias.cliente_id`/`resolucion` con trigger
        desde la reserva, tipo `no_show`, `comisiones.declarada_por_agencia` y la
        RPC `comisiones_ledger`; **enganche/TBC editables** por el armador en
        Configuración, **comisiones mensuales separadas por armador** con historial,
        **contratiempos** con historial y cliente recurrente en Clientes y
        **«Repetir última reserva»** con margen en Propuestas.
      - **Bloque 3** (`0026`): `proveniencia`, `proveniencia_detalle` y
        `referido_por` en `leads` y `clientes` (con backfill desde `leads.source`),
        selector «¿Cómo nos conociste?» con detalle obligatorio en «Otro» y campo
        «Referido por» en el formulario público y en el CRM, herencia automática del
        lead al cliente en `convertirLeadAPropuesta`, **automatización instantánea**
        de bienvenida por **Resend + Meta WhatsApp Cloud API** (con log en
        `automatizaciones_log` y configuración Meta por agencia) y **analíticas de
        proveniencia y ranking de referidos** en `/dashboard/reports`. Detalle en §6.2.
- [x] **Fase 8 — Hardening de Ciberseguridad** — **completada** (2026-12-10):
      cifrado **AES-256-GCM** del token de Meta en reposo (`utils/crypto.ts`),
      **HSTS + CSP estricta** en `next.config.ts`, validación de **Magic Bytes**
      antes de subir cualquier archivo a Storage (`utils/archivos-seguros.ts`),
      **permisos finos por puesto** en las mutaciones financieras y de
      configuración (`contextoPuedeMutarFinanzas`), validación **Zod** de los UUID
      públicos con errores neutros y política de **contraseñas de 10+ caracteres
      con mayúscula, minúscula y número** (más lista negra de filtradas). Detalle
      en §6.2 y deuda restante en §6.6.

- [x] **Fase 9 — Personalización de captación y auditoría** — **completada** (2026-12-10): migración `0027` aplicada en BD (`empresas.captacion_visual` jsonb) y remates de UI cerrados: modal `PresentacionFlota` con `createPortal` a `document.body` (overlay `position: fixed; inset: 0; zIndex: 9998`, caja `w-full max-w-4xl max-h-[88vh]`), personalizador visual de captación en `/dashboard/config` (`DisenoCaptacion` + `app/actions/captacion.ts` + `utils/captacion-visual.ts`, con `npm run db:types` regenerado incluyendo `captacion_visual`) aplicado en `/inquire/[agenciaId]` (hero, galería, titular/subtítulo y paleta), pestaña **«Auditoría»** en `/dashboard/admin` con últimos registros de `public.registro_auditoria`, filtros por tabla/operación/usuario y comparativa `datos_anteriores` vs `datos_nuevos`. Variables de entorno incompletas documentadas en `.env.local`. Pendiente la prueba E2E del criterio §13 (tarjetas de test y webhook en Live Mode, ver §6.4 #7).
      **Ampliación (2026-12-10)**: el personalizador ya no pide URLs a mano — sube las imágenes directamente al bucket `barcos-media` con validación de Magic Bytes (hero, galería de hasta 8 fotos e imagen de cabecera de la propuesta), todo dentro del mismo jsonb `captacion_visual` (sin migración nueva). Nuevo bloque «Aplicar también en la página de propuesta y pago» con toggle, mensaje editorial e imagen propia opcional (si no hay, se reutiliza la Hero); al guardar se revalidan `/inquire/[agencia]`, `/dashboard/config` y `/client/[id]`. La página de propuesta/pago (`/client/[id]`) aplica ahora el diseño de la agencia creadora vía `resolverDisenoPropuesta()` + `PortalDiseno` (paleta, estilo de tarjeta, imagen de cabecera y mensaje; con el toggle apagado se conserva el diseño de plataforma y la lógica de pago no cambia). La tarjeta de Configuración incluye vista previa en vivo con pestañas «Formulario Captación» y «Página de Propuesta» (mock sin coste, sin guardar). Detalle en §6.2.
- [x] **Fase 10 — Video en hero, Resend por empresa, WhatsApp en captación y tema
      dashboard** — **completada** (2026-12-10): migración `0028`
      (`empresas.resend_api_key`/`resend_from_email` y bucket `barcos-media` a
      25 MB con MIME de vídeo), hero imagen/vídeo con previews mejoradas
      (tarjeta del asesor y maqueta de carrusel), botón de WhatsApp directo en
      el formulario público de captación y **tema de dashboard personalizable**
      por empresa almacenado en `captacion_visual.tema_dashboard`. La API key
      de Resend se guarda **cifrada AES-256-GCM** y nunca viaja al navegador.
      Detalle en §6.2.
- [x] **Fase 11 — Abonos parciales de comisiones, historial unificado de
      movimientos y vistas Día/Semana/Mes del calendario** — **completada**
      (2026-12-10): migración `0029` aplicada en BD con `comisiones.monto_pagado`
      (backfill de las `pagada`), `comision_abonos` y `movimientos_historial` con
      RLS, función `private.fn_movimiento_historial()` con triggers en `reservas`,
      `pagos`, `comisiones` y `comision_abonos` (notifica a agencia/armador con
      importes y al capitán solo el título, sin importes) y `comisiones_ledger()`
      recreada con `monto_pagado`. Server Action `registrarAbonoComision`, panel
      `HistorialMovimientos` en Comisiones y Reservas, abonos con barra
      Pagado/Pendiente en `/dashboard/comisiones`, `ItinerarioCalendar` con vistas
      Día/Semana/Mes y filtros Todas/Pendientes/Completadas (el capitán nunca ve
      importes) y tutorial actualizado. Detalle en §6.2.
- [x] **Fase 12 — Idioma persistente por perfil ES/EN — completada**
      (2026-12-10): migración `0030` (`usuarios.idioma text NOT NULL DEFAULT
      'es' CHECK (idioma IN ('es', 'en'))`), diccionario tipado ES/EN
      (`utils/i18n.ts` + `utils/i18n-types.ts`, con `ClaveTraduccion` derivada
      del diccionario ES y `Record` completo en EN, de modo que la compilación
      falla si falta una clave), `IdiomaProvider` montado en `DashboardShell`
      desde `ContextoSesion.idioma` y Server Action `guardarIdiomaUsuario`
      (Zod) que persiste el cambio en la BD del perfil y revalida el layout;
      selector ES/EN en «Mi Perfil y Foto» (Configuración) y traducción
      aplicada con `useIdioma()` en shell/cabecera, tutorial, historial de
      movimientos y las páginas principales. El idioma se guarda por perfil
      y se aplica en todos los dispositivos y sesiones. Detalle en §6.2.
- [x] **Fase 13 — Aviso de tarifa en propuesta y verificación real de
      comisiones — completada** (2026-12-10): migración `0031`
      (`barcos.modalidad_tarifa`, campos de verificación en
      `comision_abonos` — comprobante, método, estado, motivo de rechazo y
      fecha de verificación —, tipos permitidos ampliados en el bucket
      `barcos-docs` y trigger `trg_abono_rechazado` que notifica al armador),
      insignia verde «todo incluido» / ámbar «solo barco» en el resumen de
      `/client/[id]` (sin aviso si queda `pendiente_confirmar`), selector de
      modalidad en Flota, subida de comprobante con validación Magic Bytes
      (≤10 MB, carpeta propia del usuario) y acciones
      `subirComprobanteComision` / `confirmarAbonoComision` /
      `rechazarAbonoComision`: el abono del armador nace
      `pendiente_confirmacion` sin sumar a `monto_pagado`; solo la
      confirmación de la agencia liquida (idempotente, con tope en el total)
      y confirmar un abono rechazado lo retracta. Detalle en §6.2.
- [x] **Fase 14 — Tutoriales detallados por sección — completada**
      (2026-12-10): `utils/tutoriales-seccion.ts` con guías bilingües ES/EN
      para las 12 rutas del dashboard (Inicio, Flota, Tarifas, Propuestas,
      Leads, Clientes, Reservas, Operación, Vista Capitán, Comisiones,
      Configuración y Admin) y `TutorialSeccionModal` con la mecánica estricta
      del tour global (spotlight `z-[9999]`, bloqueo fuera del objetivo,
      Anterior/Siguiente/Finalizar, «Saltar tutorial» y tarjeta centrada si el
      bloque no está visible). Botón «Tutorial de esta sección / Section guide»
      en `PageHeaderNautico` y `HeroNautico` (detección por `usePathname()` +
      evento DOM), modal único montado en `DashboardShell` y anclajes
      `data-seccion-tour` en los bloques principales. Regla permanente de
      sincronización en `.clinerules` n.º 6 y `CONTEXT.md` §7/§8. Sin SQL.
      Detalle en §6.2.
- [x] **Fase 15 — Blindaje legal LSSI-CE, RGPD, condiciones TRLGDCU y
      editor fiscal admin** — **completada** (2026-12-11): migración `0032`
      aplicada en BD y tipos regenerados (`config_plataforma` identidad
      fiscal + textos legales, `leads.consentimiento_rgpd_at`,
      `propuestas.terminos_aceptados_at`/`version_terminos`); páginas
      públicas `/legal/[slug]` (Aviso Legal, Privacidad, Cookies y
      Condiciones con TRLGDCU art. 103.l y PSD2) y `FooterLegal` en login,
      captación, portal del cliente y pase de embarque; casilla RGPD
      obligatoria en `/inquire/[agenciaId]` y casilla de aceptación de
      condiciones (art. 103.l) obligatoria antes de pagar en
      `/client/[id]`, con auditoría previa al cargo en
      `/api/stripe/cobrar`; editor fiscal/legal en `/dashboard/admin` y
      paso de tutorial `legal-admin` (ES/EN). Detalle en §6.2.
- [x] **THE TRIBE — Cerebro mono-armador de Marc, nivel de agente VIP/simple
      y tripulación múltiple por salida** — **completada** (2026-12-15):
      `0033` añade `empresas.nivel_agente` (`'vip'|'simple'`, default
      `'simple'`; IMA Club = `'vip'`, Marc como armador mono queda
      `'simple'` sin efecto) y `public.reserva_tripulacion`
      (`reserva_id`, `usuario_id`, `rol_en_salida` capitan/marinero/
      azafata/otro, `UNIQUE(reserva_id,usuario_id)`, RLS, backfill desde
      `reservas.assigned_captain_id` — la columna es `assigned_captain_id`,
      **no** `capitan_id`). `0034` recrea
      `public.mi_contexto_empresas()` devolviendo también `nivel_agente`
      (exigió `DROP FUNCTION` previo, error `42P13`), marca IMA Club como
      `'vip'`, gobierna `reserva_tripulacion` solo con
      `private.reserva_accesible` y redefine `operacion_salidas()` para
      unir `asignaciones` + `reserva_tripulacion`. `0035` corrige la
      autorización por puesto (`LIKE '%coordinador%'` en vez de igualdad
      exacta) y amplía `private.reserva_asignada()` con
      `reserva_tripulacion` para borrar las dos políticas SELECT
      históricas. Código: `nivelAgente: 'vip'|'simple'` en
      `utils/sesion.ts` (tipo `NivelAgente`, `esAgenteSimple`,
      `RUTAS_AGENTE_SIMPLE`, motivo `agente_simple` en
      `resolverAccesoRuta`) leído de la RPC en `app/actions/sesion.ts`;
      `DashboardShell` muestra el menú esencial al agente simple y
      `config/page.tsx` oculta Diseño de Captación y Tema para él;
      `PanelAdmin` permite crear agencias con nivel inicial y cambiarlo
      después (`actualizarNivelAgenteEmpresa`, solo admin y solo agencia);
      Operación asigna/quita tripulantes con estado React
      (`asignarTripulacionReserva`/`quitarTripulacionReserva` con Zod,
      sincronizando `assigned_captain_id` cuando hay capitán) con claves
      i18n ES/EN nuevas. Rebranding visible a **THE TRIBE** (layout,
      login, register, shell, resumen, portal de cliente, footer legal,
      `/legal/*`, emails, Stripe `appInfo`, textos de bienvenida de
      leads) sin tocar textos legales configurables ni migraciones
      históricas. Tipos regenerados (`42 tablas, 9 enums, 71
      relaciones`): `reserva_tripulacion`, `empresas.nivel_agente` y
      `mi_contexto_empresas.nivel_agente` ya tipados. Tutoriales ES/EN:
      paso `tripulacion-multiple` en Operación y `nivel-agente-admin` en
      Admin, anclas `data-seccion-tour` presentes. Detalle en §6.2.
- [x] **THE TRIBE — Bloque B: cobro 100% a Marc sin Stripe de agente, extras
      gratuitos incluidos por barco y checklist de preparación** —
      **completada** (2026-12-15): migración `0036` aplicada en BD con
      `config_plataforma.exigir_stripe_agencia=false` (el onboarding Stripe se
      oculta solo a la agencia pura; el armador lo ve siempre),
      `tasa_reserva=0` y `pct_comision_extras=0`. `private.lineas_propuesta`
      recreada con `search_path=''` y referencias calificadas `public.*`:
      con el interruptor apagado, la `tarifa_agencia` y los extras prepago van
      100% al armador y la tasa cero no genera línea, así que
      `/api/stripe/cobrar` crea un único grupo de cargo en la cuenta de Marc.
      Extras gratuitos en tres capas (BD: `extras.es_gratuito` con CHECK de
      precio 0; Zod/acción: `gratuito` fuerza `price=0`; UI: precio
      deshabilitado con badge «Incluido · 0 €»), tabla `barco_incluidos` con
      selector en Flota y badges «Incluido de serie en tu barco · sin coste»
      en el portal del cliente sin exigir Stripe de agencia. Checklist de
      preparación por reserva (`reserva_checklist_items`, origen
      `incluido_barco|extra_reserva`): la función
      `private.sincronizar_checklist_reserva` + triggers en `lineas_reserva`,
      `barco_incluidos` y `reservas` la mantienen sincronizada (backfill
      aplicado; conteos vivos al verificar: gratuitos 0, incluidos 0,
      ítems 0), con RLS vía `private.reserva_accesible` y acciones
      `guardarIncluidosBarco`/`marcarChecklist` en `app/actions/checklist.ts`.
      UI: `ChecklistReserva` en la pestaña «Preparación» del detalle de
      Reservas, en la Vista Capitán y con columna «Preparación» en Inicio.
      Tipos regenerados (44 tablas, 9 enums, 76 relaciones). Tutoriales
      ES/EN: pasos `checklist-inicio`, `incluidos-barco`, `checklist-reserva`,
      `checklist-capitan`, `exigir-stripe-agencia` y guía nueva de Extras
      (`cabecera-seccion`, `mis-extras`, `extra-gratuito`), con el texto de
      `stripe-config` actualizado a 0036. Detalle en §6.2.
- [x] **THE TRIBE — Bloque C: finanzas corporativas, pagos a personal e
      historial por trabajador** — **completada** (2026-12-15): migración
      `0037_the_tribe_finanzas_empresa_y_pagos_personal.sql` aplicada en BD con
      `gastos_empresa` y `pagos_empleados` (RLS `private.es_admin_plataforma()`
      o `private.es_miembro(empresa_id)`; 46 tablas públicas). Nueva pantalla
      `/dashboard/finanzas`, solo para Marc y el admin
      (`puedeVerFinanzas` en `utils/sesion.ts`: admin de plataforma o empresa
      armadora activa con `contextoPuedeMutarFinanzas`; guard de ruta con
      motivo `finanzas`, entrada en `DashboardShell` e i18n `nav.finanzas`):
      KPIs de ingresos cobrados (atribuidos vía `pagos.linea_id →
      lineas_reserva → reservas.barco_id` o `empresa_cobradora_id`), comisiones
      devengadas/pagadas (`comisiones_ledger`), gastos, pagos a empleados y
      beneficio neto; rentabilidad por barco y por agente pagador
      (`empresas.nivel_agente`: Joel VIP frente a agentes simples);
      formularios rápidos de gasto y de pago a empleado (nace `pendiente`)
      con acciones marcar pagado/cancelar/eliminar en
      `app/actions/finanzas.ts` (Zod; `movimientos_historial` con service role
      y `categoria='pago'`). Historial laboral en `/dashboard/trabajadores`:
      contador de salidas por ficha y sección expandible que combina
      `reserva_tripulacion.rol_en_salida` y `reservas.assigned_captain_id`
      (fecha, franja, barco, rol y estado); los `pagos_empleados` solo se
      cargan y se muestran si `puedeVerFinanzas`. Tipos regenerados
      (46 tablas). Tutoriales ES/EN: guía nueva de Finanzas (9 pasos) y guía
      de Trabajadores con `historial-trabajador`, con anclas
      `data-seccion-tour` en ambas pantallas. Detalle en §6.2.
- [x] **THE TRIBE — Bloque D: contrato electrónico a nombre del capitán antes
      del QR y media en alta resolución** — **completada** (2026-12-15):
      migración `0038_the_tribe_contrato_capitan_y_alta_resolucion.sql` aplicada
      en BD (47 tablas públicas) con `reserva_contratos` (RLS vía
      `private.reserva_accesible`), `config_armador.plantilla_contrato` sembrada
      y el bucket `barcos-media` a 50 MiB con MIME de imagen/vídeo; tipos
      regenerados (`plantilla_contrato` y `reserva_contratos` tipados). El
      cliente firma **en el portal** el contrato a nombre del capitán
      (titular, documento, acompañantes y firma en canvas PNG ≤300000):
      `POST /api/contratos/firmar` resuelve capitán y plantilla **en servidor**
      (`utils/contrato-capitan.ts`), exige reserva pagada
      (`confirmada|en_curso|completada|pagada`), aplica rate limits por IP y
      propuesta, es idempotente y deja movimiento en `movimientos_historial`
      con `categoria='reserva'`. **Gate del QR en servidor**: sin firma el
      portal (`app/client/[id]/page.tsx`) nunca construye `checkinUrl`, los
      emails de confirmación y recordatorio 24 h enlazan al portal para firmar
      sin filtrar el token, y el detalle de Reservas muestra «Pendiente de
      firma» en lugar del QR ficticio anterior (con firma: QR real con
      titular, capitán y acompañantes). Plantilla editable en Configuración
      (`guardarConfigArmador` + `ConfigArmador.tsx`, ancla `config-armador`).
      Media alta resolución: `utils/archivos-seguros.ts` exporta 25 MB imagen /
      50 MB vídeo y lo aplican `GestorMultimedia`, `PresentacionFlota` y
      `DisenoCaptacion`. Tutoriales ES/EN actualizados (`pase-qr`,
      `config-armador`). Detalle en §6.2.
- [x] **THE TRIBE — Bloque E: bandeja WhatsApp VIP en vivo y Centro de Canales
      Externos API/iCal** — **completada** (2026-12-15): migración `0039` aplicada
      en BD (50 tablas públicas) con `whatsapp_conversaciones` y
      `whatsapp_mensajes` (hilos por empresa y teléfono, `no_leidos`), `canales_api_keys`
      (SHA-256; la clave solo se ve al crearla) y `barcos.ical_token` único con
      backfill. RLS con `private.es_admin_plataforma()` / `private.es_miembro(empresa_id)`.
      Webhook Meta (`GET hub.verify_token` + `POST` con service role por
      `empresas.meta_phone_number_id`) que hace upsert de conversación e inserta
      el mensaje. Bandeja `/dashboard/whatsapp` solo para Joel VIP, Marc y admin
      (`puedeVerWhatsapp`; bloquea tripulación, capitán y agente simple):
      lista, hilo, marcar leída y responder vía `enviarMensajeWhatsapp` guardando el
      saliente. Centro de Canales `/dashboard/canales` solo Marc/admin
      (`puedeVerCanales`): crear/revocar API keys y regenerar el token iCal por
      barco. APIs públicas: `GET /api/canales/flota` (Bearer/`x-api-key`, flota
      activa con tarifas, incluidos/extras y ocupaciones en tiempo real) y `GET
      /api/canales/ical/[token]` (`.ics` con reservas confirmadas/en curso y TBC/
      bloqueos vigentes, con horas Europe/Ibiza→UTC o día completo) listas para
      Click&Boat y Viator. Todo va contra la Cloud API de Meta como cliente
      directo (sin intermediarios). Tipos regenerados (50 tablas). Tutoriales
      ES/EN nuevas guías de WhatsApp (4 pasos) y Canales (6 pasos) con anclas
      `data-seccion-tour`. Con esto THE TRIBE (Bloques A–E) queda completado.
      Detalle en §6.2.
- [x] **THE TRIBE — Datos demo completos del flujo y corrección de dos triggers
      que rompían las reservas** — **completada** (2026-12-16):
      `scripts/seed-the-tribe-demo.sql` (19 secciones, **idempotente**: UUIDs
      fijos + `ON CONFLICT`, `do nothing` en las tablas con triggers de
      historial y `WHERE … is distinct from` en `reservas`) sembrado contra
      THE TRIBE (`1a67dda8-…`) con las agencias VIP Joel y Externa:
      `config_armador` (30 % depósito, 60 min TBC y plantilla de contrato),
      4 barcos, 8 extras (4 gratuitos + 4 de pago), 14 `barco_incluidos`,
      96 tarifas (4 barcos × 4 temporadas × 2 duraciones), 2 acuerdos de agencia,
      3 clientes, 3 leads, 4 propuestas, 4 franjas de disponibilidad, 3 reservas
      (`de000001` confirmada con saldo pendiente en efectivo, `de000002`
      pagada y `de000003` completada), 8 líneas de reserva, 11 pagos,
      3 comisiones, 2 abonos de comisión, 5 filas de `reserva_tripulacion`,
      checklist con 2 de sus 4 ítems completados, 5 gastos de empresa,
      4 pagos a empleados, 2 conversaciones y 5 mensajes de WhatsApp y
      19 movimientos de historial. Doble ejecución verificada: los 22 conteos
      quedan idénticos (prueba de idempotencia) y cuadran los importes
      (cobrado + pendiente = `total_price` en las tres reservas).
      Migraciones: `0040_fix_fn_sync_checklist_reserva_reservas.sql`
      (`private.fn_sync_checklist_reserva()` usaba `NEW.reserva_id` también en
      el trigger sobre `public.reservas`, cuya PK es `id`, y hacía fallar
      cualquier INSERT/UPDATE en reservas; ahora discrimina por
      `TG_TABLE_NAME`) y `0041_fix_fn_movimiento_historial_records.sql`
      (`private.fn_movimiento_historial()` declaraba `v_ant`/`v_nuevo` como
      `record` y les asignaba `NULL`, así que los triggers `trg_mov_*`
      abortaban con `record "v_ant" is not assigned yet`; reescrita con
      `NEW`/`OLD` directos y `return new;`). Sin cambios en `app` ni `utils`.
- [x] **THE TRIBE — Bloque E (ampliación): sincronización entrante de canales
      `.ics` y webhook de reservas (`0042`)** — **completada** (2026-12-16):
      migración `0042_the_tribe_sincronizacion_entrante_canales.sql` aplicada en
      BD (`canales_feeds_ical`, `reservas_externas` y
      `disponibilidad.reserva_externa_id`; RLS por empresa, tipos regenerados).
      `utils/ical-entrante.ts` (descarga `.ics` con URL https obligatoria y
      bloqueo de hosts internos, parser RFC 5545 básico),
      `utils/canales-sincronizacion.ts` (`sincronizarFeedsEmpresa`,
      `aplicarBloqueos`, `liberarBloqueosDeReserva`, `cancelarReservasDeFeed`,
      `aplicarReservaExternaWebhook` + Zod) y acciones en `app/actions/canales.ts`
      (`crearFeedIcal`, `alternarFeedIcal`, `eliminarFeedIcal`,
      `sincronizarCanalesIcal`). APIs nuevas: `POST /api/canales/sincronizar`
      (cron externo) y `POST /api/canales/reservas` (webhook de reservas y
      cancelaciones), ambas con API key y rate limit; `GET /api/canales/flota`
      publica además las reservas externas confirmadas como ocupaciones
      `canal:<plataforma>`. Centro de Canales con 4 secciones nuevas (alta de
      feed, lista con estado/errores, reservas externas y guía del webhook) y el
      Calendario de disponibilidad pinta en ámbar las franjas bloqueadas por un
      canal externo (no se liberan a mano). Tutoriales ES/EN actualizados
      (4 pasos nuevos en Canales y guía nueva de Calendario). **Verificado**
      (2026-12-16): `tsc --noEmit` + `eslint app utils` sin errores ni avisos
      (`GATE_OK`) y `next build` con `EXIT=0` (`BUILD_OK`). Detalle en §6.2.

- [x] **THE TRIBE — Cobro directo en cuenta maestra, cron de canales cada
      5 minutos y horarios de temporada 2027 editables (`0043`)** —
      **completada** (2026-12-16): migración
      `0043_stripe_directo_cron_canales_y_horarios_2027.sql` aplicada en BD
      (54 tablas públicas). Añade `config_plataforma.stripe_cobro_directo`
      (interruptor global del modo de cobro), las tablas `temporada_tramos` y
      `temporada_tramos_franjas` (lectura para `authenticated`, escritura solo
      `private.es_admin_plataforma()`) sembradas con la **temporada 2027**
      (5 tramos: 20 abr→15 may, 16 may→10 ago, 11→31 ago, 1→19 sep,
      20 sep→31 oct; 25 franjas `half`/`full` con notas `sunset`/`varía`) y el
      job de `pg_cron` `canales-sincronizar-cada-5m` (jobid 3) que llama cada
      5 minutos a `/api/canales/sincronizar` con el secreto del vault
      `cron_secret`. Código: modo directo en `utils/stripe.ts` y
      `/api/stripe/cobrar` (los cargos con tarjeta van a la cuenta plataforma y
      el webhook concilia igual, sin depender de `event.account`), toggle
      «Cobro directo en cuenta maestra» en `/dashboard/admin` (ancla
      `config-cobro-directo`), `utils/horarios-temporada.ts` (tipos, constantes
      y helpers de horarios de temporada, seguro para cliente),
      `app/actions/franjas.ts` con CRUD completo de tramos y franjas
      (`listarTramosTemporada`, `guardarTramo`, `eliminarTramo`,
      `guardarFranjaTramo`, `eliminarFranjaTramo`, Zod y
      `revalidarFranjas()`) y `consultarFranjasDisponibles` con respaldo en el
      tramo de temporada cuando el barco no tiene franjas propias, y
      `HorariosTemporada.tsx` en `/dashboard/config` (selector de temporada,
      alta/edición/borrado de tramos y franjas por tipo, ancla
      `config-horarios-temporada`). Tipos regenerados. Tutoriales ES/EN nuevos:
      `config-horarios-temporada` (Configuración) y `config-cobro-directo`
      (Admin), con los pasos de Canales reescritos para el cron de Supabase.
      **Verificado** (2026-12-16): `tsc --noEmit` + `eslint app utils` sin
      errores ni avisos (`GATE_OK`) y `next build` con `EXIT=0`. Detalle en §6.2.
      **Pendiente de acción del usuario**: crear en Supabase los secretos del
      vault `cron_secret` (mismo valor que `CRON_SECRET` en Vercel) y `app_url`
      (por defecto `https://boatingibiza.com` si se omite).
- [x] **THE TRIBE — Bloque E: chat de WhatsApp real en Propuestas** —
      **completada** (2026-12-16): el `ChatModal` de `/dashboard/proposals` deja
      de leer las tablas heredadas `conversaciones`/`mensajes` y se conecta al
      hilo real de la bandeja (`whatsapp_conversaciones` / `whatsapp_mensajes`),
      enviando por **Meta WhatsApp Cloud API**. `app/actions/whatsapp-inbox.ts`
      expone `cargarHiloWhatsappPropuesta` (carga el hilo del teléfono del
      cliente y marca `no_leidos = 0`) y `enviarWhatsappPropuesta` (crea la
      conversación si no existe), ambas con `guardWhatsapp`, y comparten los
      helpers `telefonoDePropuesta` (`clientes.phone` → último `leads.phone`
      normalizado con `digitosWhatsapp`) y `enviarEnConversacion` (que ahora usa
      también `responderWhatsapp`). `app/actions/sesion.ts` añade
      `obtenerAccesoWhatsapp()` (`{ puedeVer, empresaId }`), de modo que el
      botón de chat de Propuestas y el propio modal quedan ocultos al agente
      simple (`nivel_agente = 'simple'`) y a tripulación. `ChatModal.tsx` se
      reescribe: estados de carga/error/sin teléfono/sin mensajes, burbujas
      entrantes y salientes con hora, enlace «Abrir bandeja completa» y scroll
      con `desplazarAlFinalVertical`. `proposals/page.tsx` calcula los no leídos
      cruzando el teléfono normalizado del cliente con `no_leidos` de la
      conversación. i18n ES/EN (`propuestas.chat.*`) y tutoriales
      (`tabla-propuestas`, nuevo paso `chat-propuesta`, `responder-whatsapp`).
      **Verificado** (2026-12-16): `tsc --noEmit` + `eslint app utils` con
      `TSC_EXIT=0` y `ESLINT_EXIT=0`, y `next build` con `BUILD_EXIT=0`.
- [x] **Leads — «Analizar» con IA acepta campos nulos del lead** — **completada**
      (2026-12-16): el botón Analizar fallaba con
      `Invalid input: expected string, received null` porque el `leadSchema` de
      `/api/generate-message` usaba `.optional()` y Supabase devuelve `null` en las
      columnas vacías de `leads`. Ahora `/api/generate-message` valida con
      `.nullish()` y con `z.union([z.number(), z.string()]).nullish()` en
      `budget`/`personas`/`guests`, `/api/generate-proposal` (legado) aplica el
      mismo criterio con nombre de respaldo, y `app/dashboard/leads/page.tsx`
      normaliza los nulos a `undefined` (`leadParaAnalisis`) y muestra en un toast
      el motivo legible de cualquier fallo (campo + mensaje de Zod). Sin cambios de
      SQL ni de UI. **Verificado** (2026-12-16): `GATE_OK` (tsc + eslint sin
      errores ni avisos) y `BUILD_OK`. Detalle en §6.2.
- [x] **Bloque 0047 — Acuerdos firmables armador ↔ agencia, calendario de
      consulta para agencias (broker), depósito condicionado al acuerdo e i18n
      EN del interior** — **completada** (2026-12-17): migración `0047` aplicada
      en BD (`acuerdos_agencia` gana `puede_cobrar_deposito`, `condiciones_texto`
      y las firmas `firmado_armador_el/nombre` + `firmado_agencia_el/nombre`; el
      trigger `private.proteger_firmas_acuerdo()` rechaza con `42501` cualquier
      escritura de firmas que no venga de `service_role`, y `public.reservar_tbc`
      exige el acuerdo firmado por ambas partes para retener franjas). Interior
      del dashboard: `/dashboard/acuerdos` reescrito con `AcuerdosClient.tsx`
      (condiciones, «Guardar condiciones» / «Guardar y firmar», firma de la
      agencia), `utils/acuerdos.ts` como módulo puro compartido,
      `consultarAcuerdoBarco` y `consultarPermisoDepositoBroker` en
      `app/actions/acuerdos.ts`, aviso y botón bloqueado en Propuestas sin
      acuerdo firmado, depósito del broker (brief v1) y `CobroDepositoBroker`
      condicionados a `acuerdoAutorizaDeposito`, calendario de solo lectura para
      agencias con los barcos de acuerdo vigente, tarjeta CRM en Inicio y
      traducción EN del interior (`calendario.*`, `acuerdos.*`,
      `propuestas.acuerdo-sin-firmar-*`, `inicio.crm-*`, `deposito.*`).
      Tutoriales ES/EN con `inicio-crm`, `calendario-consulta`,
      `deposito-bloqueado`, `editar-acuerdo` y `acuerdo-sin-firmar-propuesta`.
      **Verificado** (2026-12-17): `tsc --noEmit` + `eslint app utils` con
      `GATE_OK` y `next build` limpio (`BUILD_OK`). Detalle en §6.2.
- [x] **Bloque 0048 — Ficha técnica extendida y seguro privado del barco,
      calendario con doble vista (`Por barco` / `Por día`) + modal rápido de
      detalle y acuerdos agrupados por par `(armador, agencia)`** — **completada**
      (2026-12-17): migración `0048_ficha_barco_portbase_calendar_y_acuerdos.sql`
      (aplicada en BD) con `barcos.ficha_extendida` / `barcos.seguro_privado` y la
      consolidación de `acuerdos_agencia` a una sola fila por par (índice único
      `(armador_id, agencia_id)`). `FichaBarcoPanel.tsx` edita la ficha técnica
      extendida y el seguro privado desde Flota; `calendar/page.tsx` estrena
      conmutador `Por barco` / `Por día`, rejilla flota × franjas, leyenda de
      estados y modal de detalle del barco; `utils/acuerdos.ts` añade
      `agruparAcuerdosPorPar` y `/dashboard/acuerdos` pinta un acuerdo por par.
      Calendario sube a la 2.ª posición del menú lateral. Tutoriales ES/EN
      actualizados (`ficha-tecnica`, `seguro-privado`, `lista-acuerdos`,
      `toggle-vista`, `vista-por-dia`, `externas-dia`, `leyenda-calendario`,
      `modal-detalle-barco`, etc.). Detalle en §6.2.


- [x] **Mantenimiento — Auto-navegación de pestañas y vistas en tutoriales
      detallados por sección** — **completada** (2026-12-11):
      `prepararSelector` en `utils/tutoriales-seccion.ts` y auto-clic +
      re-medición fluida en `TutorialSeccionModal.tsx`; anclas
      `data-tour-tab` en `PanelAdmin`, `ToggleVistaItinerario`, Comisiones y
      el detalle de Reservas, sin tocar SQL ni la lógica de negocio. Detalle
      en §6.2.
- [x] **Mantenimiento — Limpieza ESLint/TypeScript en `app` y `utils`** —
      **completada** (2026-12-10): `npx tsc --noEmit` y `npx eslint app utils
      --format compact` sin errores ni avisos. Corregidos los 14
      `react-hooks/set-state-in-effect` (carga inicial envuelta en función
      `async` dentro del efecto o derivación en render), el `useCallback` sin
      usar y el `exhaustive-deps` de `barcosVisibles` (ahora `useMemo`) en
      `ConvertirPropuestaDrawer.tsx`, y el import faltante de `useMemo` en
      `app/client/[id]/PagoUnico.tsx`. Sin cambios de lógica de negocio ni de
      SQL. Nota: ESLint 9 ya no incluye el formatter `compact`, así que se
      añadió `eslint-formatter-compact` como devDependency para poder usar
      `--format compact`. Commit `c82a0b7`
      (`chore(lint): limpiar avisos de ESLint y TypeScript`).
      Verificación posterior (2026-12-10): el diff `bbbed79..HEAD` solo toca
      `CarruselBarcoLujo.tsx` (inicializador perezoso de `useState`) y
      `clients/page.tsx` (variantes sin usar retiradas); `rates`, `login` y
      `utils/emails.ts` quedan intactos y `npx tsc --noEmit` pasa con 0 errores,
      por lo que los errores del panel Problems eran de un estado transitorio
      del editor y no hacía falta restaurar cierres en disco.
      Nueva comprobación (2026-12-10): reaparecieron en el panel Problems
      `'}' expected` (887–899) y `Cannot find name 'plantillaSeguimiento'`
      (línea 552); en disco `plantillaBienvenidaLead` cierra correctamente
      (956–957) y `plantillaSeguimiento` queda a nivel raíz (960).
      `npx tsc --noEmit` y `npx eslint utils/emails.ts` pasan con 0 errores,
      sin cambios en `utils/emails.ts`.
      Nueva verificación (2026-12-10): en disco `plantillaBienvenidaLead`
      (línea 875) devuelve su HTML completo usando `nombre`, `mensaje`,
      `filas` y `botonWhatsapp`, y `plantillaSeguimiento` (línea 960) queda
      a nivel raíz del módulo; `npx tsc --noEmit` y
      `npx eslint utils/emails.ts` pasan con `0 errors, 0 warnings`.
       Nueva comprobación (2026-12-10): reaparecieron en el panel Problems
       errores de cierre en `app/actions/registros.ts` (función desde la
       línea 162), `app/dashboard/components/DashboardShell.tsx` (línea
       254/552), `app/dashboard/rates/page.tsx` (línea 153/364) y
       `app/dashboard/ResumenDashboard.tsx` (línea 175/344) al añadir
       `data-seccion-tour` en `9e11fa1`. En disco los cuatro cierran
       correctamente — el diff de `9e11fa1` abre y cierra a la vez
       `<div data-seccion-tour>` en `rates` y `ResumenDashboard`, solo
       añade el atributo en `DashboardShell` y ni toca `registros.ts`
       (sin JSX) — y `npx tsc --noEmit` (vía `cmd /c "npx.cmd tsc --noEmit
       > tsc.txt 2>&1"`) pasa con 0 errores en dos ejecuciones, sin
       cambios en los cuatro archivos; eran de nuevo diagnósticos
       transitorios del editor.


### 6.2 Módulos ya implementados

**Base de datos** (Supabase cloud, proyecto `yxlciorjqvbsfzbhtrkm`)

- **55 tablas** en español snake_case: las 35 de v3 §4 (`conversaciones` y
  `mensajes` cuentan como dos) más `agencia_barco_media` (`0046`),
  `temporadas`, `publicaciones_marketing`,
  `automatizaciones_log`, `barco_media_agencia`, `comision_abonos`,
  `movimientos_historial`, `reserva_tripulacion` (THE TRIBE `0033`),
  `barco_incluidos` y `reserva_checklist_items` (THE TRIBE Bloque B `0036`),
  `gastos_empresa` y `pagos_empleados` (THE TRIBE Bloque C `0037`),
  `reserva_contratos` (THE TRIBE Bloque D `0038`) y
  `whatsapp_conversaciones`, `whatsapp_mensajes` y `canales_api_keys`
  (THE TRIBE Bloque E `0039`), `canales_feeds_ical` y `reservas_externas`
  (THE TRIBE Bloque E ampliación `0042`) y `temporada_tramos` y
  `temporada_tramos_franjas` (`0043`),
  conservadas/añadidas a propósito (ver §6.2 y §6.6).
- `membresias` (N:M usuario–empresa, v3 §4 #3) poblada: los 3 usuarios semilla
  están vinculados a **IMA Club** con `puesto` heredado de `usuarios.role` y
  `activo = true`. `empresas` tiene **IMA Club** (agencia) y **Marc** (armador).
- Datos piloto con dueño asignado: 8 `barcos` → Marc; 9 `clientes` y 5 `leads`
  → IMA Club (antes tenían `empresa_id`/`agencia_propietaria_id` nulos).
- **RLS estricto por tenant** en las 37 tablas (migración
  `0003_consolidar_membresias_y_rls_v3.sql`): ninguna política para `anon`,
  aislamiento por `membresias`, `clientes` por `agencia_propietaria_id`,
  `propinas` visible solo para su `capitan_id`, y barcos/tarifas/disponibilidad
  de una agencia solo si hay `acuerdos_agencia` que la autorice.
- Funciones de aislamiento en el esquema **`private`** (no expuesto por
  PostgREST): `SECURITY DEFINER`, `search_path = ''` y `EXECUTE` solo para
  `authenticated`.
- `handle_new_user()` corregido (insertaba en `public.users`, tabla ya
  renombrada) y cerrado a `anon`/`authenticated`, igual que `rls_auto_enable()`
  y `fn_registrar_auditoria()`.
- `config_plataforma`: `tasa_reserva = 0.00`, `pct_tasa_reserva = 0.00`,
  `pct_comision_extras = 0.00` y `exigir_stripe_agencia = false` (THE TRIBE
  `0036`; antes tasa fija 20 € y comisión de extras 10 %, editarlos en Admin),
  `quien_asume_stripe = 'empresa'`. 6 `franjas_horarias` iniciales (San Antonio
  + ruta Ibiza city→Formentera).
- Auditoría: `registro_auditoria` + `fn_registrar_auditoria` + triggers en
  tablas sensibles.
- Tipos TypeScript en `utils/database.types.ts` (54 tablas; regenerables con
  `npm run db:types`).
- Limpieza legada: `propinas_cerradas`, `extras_servicios`, `reservas_extras` y
  `acceso_barcos` eliminadas (vacías y sin equivalente en v3 §4).

**Migración `0004_unificar_columnas_v3_y_defaults.sql` (cierre de la deuda §6.6)**

- Columnas unificadas a español snake_case **conservando datos** (`RENAME
  COLUMN`): `empresas.nombre`, `clientes.nombre/apellidos/documento/
  consentimiento_rgpd`, `barcos.descripcion/imagenes`, `tarifas.barco_id/
  temporada_id/duracion_horas`, `reservas.barco_id/fecha/clave_franja`,
  `propuestas.barco_id/fecha/clave_franja/agencia_id`, `leads.agencia_id`,
  `pagos.reserva_id`, `pasajeros.reserva_id`, `propinas.reserva_id/importe/
  notas`, `conversaciones.propuesta_id`, `mensajes.conversacion_id`,
  `notificaciones.usuario_id`, `comisiones.reserva_id/porcentaje`.
- `empresas`: `type` volcado a `tipos[]` (con `proveedor` →
  `proveedor_servicios`) y eliminado; `name` renombrado a `nombre`.
  `clientes.agency_id` unificada en `agencia_propietaria_id` y eliminada.
- **Defaults de tenant**: `private.mi_empresa_principal()` (empresa activa del
  usuario según `membresias`, prioriza agencia) rellena
  `clientes.agencia_propietaria_id`, `propuestas.agencia_id`, `leads.agencia_id`
  y `barcos.empresa_id`; `propinas.capitan_id` usa `private.mi_usuario_id()`.
  Los INSERT del dashboard ya pasan RLS sin ser admin de plataforma.
- `tarifas`: `route` pasa a `NOT NULL DEFAULT 'Estándar'` y `rates_unique_key`
  cubre `(barco_id, temporada_id, duracion_horas, route)` → el `upsert` de la
  pantalla Tarifas actualiza en vez de duplicar.
- `extras.empresa_proveedora_id uuid REFERENCES empresas(id)` (v3 §4 #23) con
  índice; NULL = extra global.
- Funciones `private.reserva_visible_empresa()` y `private.propuesta_visible()`
  recreadas con las columnas nuevas (su cuerpo SQL no se actualiza solo con
  `RENAME`).
- Tipos regenerados con `npm run db:types`; `tsc --noEmit` y `npm run build`
  pasan con `EXIT=0`.

**Fase 1 — Acuerdo piloto y motor TBC (migraciones `0005` y `0006`)**

- `config_armador` de **Marc**: `pct_deposito = 30`, `minutos_tbc = 60`; y
  `acuerdos_agencia` **Marc → IMA Club**: `flota_completa = true`,
  `pct_comision = 20`, `base_comisionable = 'solo_barco'`,
  `conceptos_excluidos = {combustible, extras}`. Son valores de arranque
  **editables por SQL**: ninguna función los lleva fijos (regla §8).
- `public.reservar_tbc(barco, fecha, franja, agencia?)`: `SECURITY DEFINER`,
  `search_path = ''`, `pg_advisory_xact_lock` por barco+fecha, rechaza fechas
  pasadas, libera TBC caducados antes de evaluar, bloquea solapes horarios
  reales (`franjas_horarias`, Full Day ⇄ Morning/Afternoon) y usa
  `UNIQUE (barco_id, fecha, clave_franja)` como última barrera. La expiración
  sale de `config_armador.minutos_tbc` del armador (falla si no existe).
- `public.liberar_tbc_expirados()`: libera los TBC caducados y crea una
  notificación `tbc_expirado` por cada usuario activo de la agencia.
- `public.liberar_tbc(barco, fecha, franja)` (liberación manual) y
  `public.barcos_disponibles(fecha, franja, agencia?)` (flota autorizada por
  `acuerdos_agencia` y libre para esa franja).
- `0006_corregir_escapes_franjas.sql`: normaliza `\u00f1`/`\u2013` literales de
  la semilla de `franjas_horarias` para que las claves casen con los slots de la
  UI y con el motor de TBC.
- Generador de tipos ampliado: `scripts/schema-snapshot.txt` admite
  `[FUNCTIONS]` y `npm run db:types` tipa `supabase.rpc(...)`. Zod `^4.6.7`
  añadido como dependencia.
- **Server Actions** en `app/actions/disponibilidad.ts` (todas con Zod y
  `ActionResult<T>`): `crearTbc`, `liberarTbc`, `liberarTbcExpirados` y
  `consultarBarcosDisponibles`.
- **UI Propuestas**: al crear la propuesta se llama a `crearTbc` y, si el
  bloqueo falla, la propuesta se deshace; se muestra “TBC hasta HH:MM” y un
  botón para liberarlo; el selector de barco se cruza con
  `consultarBarcosDisponibles`.
- **UI Calendario**: botón “Liberar TBC caducados”, liberación de TBC propios
  vía RPC y bloques manuales guardados como `bloqueado` (ya no expiran).

**Fase 1 — Portal público server-side y pago único (migración `0007`)**

- `utils/supabase-admin.ts`: cliente **service role** con `import 'server-only'`
  (el build falla si se importa desde `"use client"`) y guard de runtime. Lee
  `SUPABASE_SERVICE_ROLE_KEY`; nunca se expone al navegador.
- **Portal `/client/[id]` reescrito como Server Component**: lee con service role
  y muestra solo lo permitido: propuesta, barco (sin capitán), desglose de
  líneas, estado del TBC y chat. Sin políticas `anon` (v3 §3.3).
- **Server Actions** `app/client/[id]/actions.ts` (Zod): `enviarMensajeCliente`
  (mensaje `sender_type='client'` + notificación interna a los usuarios de la
  agencia) y `aceptarPropuesta` (**retirada en `0020`**: la aceptación solo ocurre
  en `confirmar_pago_propuesta`, después del cobro).
- **`public.desglose_propuesta(id)`** y **`public.aceptar_propuesta(id)`** +
  helper `private.lineas_propuesta(id)`:
  - depósito = `precio_base_barco × config_armador.pct_deposito`;
  - tarifa de agencia = margen de la propuesta (si existe);
  - extras prepago (agregados al armador en el piloto);
  - tasa = `config_plataforma.tasa_reserva` (20 €, cobrador `NULL` = plataforma);
  - saldo = `precio_base_barco − depósito`;
  - `reservas.total_price = pago_inicial + saldo`.
  Ejemplo v3 §6.3 verificado en BD: 1.000 € + 50 € tarifa → hoy 370 €
  (300 Marc + 50 IMA + 20 plataforma), saldo 700 €, total 1.070 €.
- **Aceptación atómica** (idempotente por `proposal_id` con `FOR UPDATE`):
  valida TBC vigente, crea reserva `pendiente_pago` + `lineas_reserva`, pasa la
  franja a `reservado`, marca la propuesta `aceptada` y notifica a la agencia.
  ⚠️ **Sustituida en `0020`** por `confirmar_pago_propuesta`, que exige el cobro
  previo (ver «Fase 3 — Pago atómico de la propuesta»).
- `app/api/generate-proposal` y `app/api/generate-message`: usan
  `utils/server.ts` (sesión con cookies) y Zod; el primero exige TBC. Ya no queda
  ningún API route con cliente anónimo global/anon key.
- Tipos: `npm run db:types` tipa las 6 RPC y admite columnas nullable en
  `RETURNS TABLE`. `tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 1 — Cobro real con Stripe Connect (migración `0008`)**

- Dependencias: `stripe@23`, `@stripe/stripe-js`, `@stripe/react-stripe-js`.
- `utils/stripe.ts` (`server-only`): lee `STRIPE_SECRET_KEY` en runtime (el build
  no falla si aún no está). `utils/stripe-pagos.ts`: confirma la reserva y genera
  la comisión pendiente de forma idempotente.
- `0008_fase1_stripe_connect_pagos.sql`: añade a `pagos`
  `linea_id/empresa_cobradora_id/application_fee/comision_stripe/stripe_ids` y a
  `comisiones` `estado/pagada_el` + índice único por reserva.
- **Onboarding**: `app/actions/stripe-connect.ts` crea la cuenta conectada con el
  bloque `controller` de **Managed Risk** (sin `type: 'express'`):
  `losses.payments = 'stripe'`, `fees.payer = 'account'` y
  `stripe_dashboard.type = 'express'`, país ES y `card_payments` + `transfers`.
  Guarda `empresas.stripe_account_id`, genera `accountLinks` con
  `refresh_url`/`return_url` en HTTPS (`NEXT_PUBLIC_SITE_URL` o
  `x-forwarded-proto` + host) y verifica `charges_enabled`. Si Stripe devuelve
  `resource_missing` para el id guardado, lo limpia en BD y crea una cuenta
  nueva. UI en `/dashboard/config` con alerta roja en pantalla si el onboarding
  falla.
- **Página de pago única**: el portal monta Stripe Elements con un **SetupIntent**
  (la tarjeta se introduce una sola vez). `/api/stripe/cobrar` clona el
  PaymentMethod a cada cuenta conectada y hace **direct charges** por grupo de
  `lineas_reserva`; la tasa se retiene como `application_fee_amount` en el cargo
  del barco (o de la agencia si no hay barco). Registra en `pagos` intentos,
  completados, fallidos y reembolsados con `stripe_ids`, `application_fee` y
  `comision_stripe`. Si un cargo falla, reembolsa los anteriores y la reserva no
  se confirma.
- **Webhook** `/api/webhooks/stripe`: verifica `STRIPE_WEBHOOK_SECRET`; con
  `payment_intent.succeeded` confirma los `pagos`, pasa la reserva a `confirmada`
  y crea la comisión desde `acuerdos_agencia` (`pct_comision`; base `solo_barco`).
- `tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 2 — Operación, trabajadores y propinas (migración `0009`)**

- `0009_fase2_asignacion_trabajadores.sql`: enum `reservation_status` con
  `en_curso` (v3 §5.1), índice único `asignaciones(reserva_id, usuario_id)` e
  índices de apoyo para documentación y días libres.
- `public.asignar_trabajador(reserva, usuario, puesto)` (`SECURITY DEFINER`,
  `search_path = ''`, solo `authenticated`): exige membresía **activa** del
  trabajador en la empresa del barco o en la agencia de la propuesta, rechaza
  documentación caducada (`caduca_el < current_date`) y `dias_libres`, y bloquea
  **solapes multiempresa** comparando las horas reales de `franjas_horarias` con
  las demás `asignaciones` del mismo día (serializado con
  `pg_advisory_xact_lock` por usuario+fecha). Si el puesto es de capitán refleja
  `reservas.assigned_captain_id` y notifica al trabajador (la RLS de
  `notificaciones` solo permite insertar para uno mismo).
- `public.operacion_salidas(fecha?, solo_asignadas?)`: vista diaria y vista
  capitán sin precios, comisiones ni márgenes; el único importe es el **pendiente
  de cobro** (v3 §3.2). Resuelve el titular aunque el armador no pueda leer
  `clientes` y los extras aunque el capitán no pueda leer `lineas_reserva`.
- `public.saldo_pendiente_reserva(id)` y `public.cobrar_saldo_manual(id, metodo)`
  (`efectivo` | `tpv` → `tarjeta_manual`): registra `pagos` tipo `saldo`, deja la
  reserva `completada` y **no abre la tabla `pagos` al capitán** (v3 §3.2).
- `app/actions/operacion.ts` (Zod + `ActionResult<T>`): `asignarTrabajadorReserva`,
  `registrarCheckInYContrato` (pasajeros + contrato firmado + reserva
  `en_curso`), `cobrarSaldoManual`, `registrarPropinaCapitan` (solo la ve el
  capitán) y `guardarMetodoCobroTrabajador` (QR/link de propinas, v3 §10).
- UI: **Vista diaria de Operación** (`/dashboard/operacion`: salidas del día,
  barco, franja, titular, pasajeros, extras, capitán/tripulación, pendiente de
  cobro, check-in con firma y asignación de trabajadores) y **Vista Capitán**
  móvil-first (`/dashboard/capitan`: solo sus salidas, pendiente de cobro, check-in,
  propina privada y QR de su método de cobro). `CheckInModal` compartido y enlaces
  nuevos en la navegación del dashboard.
- Tipos regenerados (10 funciones RPC); `tsc --noEmit` y `npm run build` con
  `EXIT=0`. RPC verificadas por SQL con *rollback*: solape bloqueado, día libre y
  documento vencido bloqueados, saldo 1.000 → depósito 300 → pendiente 700 →
  cobro → reserva `completada`.

**Fase 2 — Interfaz por tipo de empresa, comisiones y cancelaciones (`0010`/`0011`)**

- `utils/sesion.ts` + `app/actions/sesion.ts`: contexto multiempresa (membresías
  activas con `empresas.tipos[]`, `puesto` y `permisos`) y cambio de empresa activa
  en la cookie `empresa_activa_id`. `app/dashboard/layout.tsx` pasa a **Server
  Component** y delega en `components/DashboardShell.tsx`; el selector de empresa
  se muestra si hay más de una membresía.
- **Menú dinámico** por `tipos[]` y puesto (v3 §3.3): agencia (leads, propuestas,
  clientes, reservas, productos propios, comisiones, configuración), armador (flota,
  tarifas, calendario, acuerdos, operación diaria, trabajadores, comisiones,
  configuración), proveedor de servicios (mis extras + servicios asignados +
  configuración) y capitán/tripulación (**solo vista capitán**). Los permisos
  `ver_comisiones`, `crear_productos` y `asignar_trabajadores` de
  `membresias.permisos` ocultan entradas; el admin de plataforma conserva el menú
  completo.
- Páginas nuevas para esos enlaces: `/dashboard/productos` (villas y packs con
  `productos_agencia`), `/dashboard/acuerdos` (comisión y base comisionable de
  `acuerdos_agencia`, editable por el armador) y `/dashboard/trabajadores` (puesto,
  documentación vencida y días libres, con activar/desactivar). Acciones Zod en
  `app/actions/empresa.ts`.
- `0010_fase2_comisiones_y_cancelaciones.sql`: `comisiones.estado` admite
  `pagada_armador` y `anulada`, con `referencia`, `pagada_por` y `confirmada_el`;
  `reembolsos` con ids de Stripe, porcentaje y quién cancela; `reservas` con
  `cancelada_el`/`cancelada_por`/`motivo_cancelacion`; semilla editable de
  `politicas_cancelacion` (tramos 30/15/7/0 días y causas de fuerza mayor).
- `app/actions/comisiones.ts` + `/dashboard/comisiones`: liquidación en **2 pasos**
  (v3 §3.3 y §7). El armador marca `pagada_armador` con fecha y referencia; la
  agencia confirma la recepción (`estado = 'pagada'`). Se muestran base, %, importe,
  antigüedad y los totales pendientes/liquidados.
- `app/actions/cancelaciones.ts` + pestaña **Cancelación** en el detalle de reserva
  (v3 §8): `previsualizarCancelacion` calcula el % según `politicas_cancelacion`
  (100 % íntegro, tasa de 20 € incluida, si cancela el armador) y
  `cancelarReservaYReembolsar` ejecuta `stripe.refunds.create` en cada cuenta
  Connect con `refund_application_fee: true` cuando cancela el armador, registra
  `reembolsos` y libera la franja.
- `0011_fase2_cancelacion_atomica.sql`: `public.registrar_cancelacion(...)`
  (`SECURITY DEFINER`, `search_path = ''`, solo `authenticated`) cierra en una
  transacción la reserva `cancelada`, la comisión `anulada` (si cancela el armador)
  y la franja `disponible`.
- Tipos regenerados (11 funciones RPC, 61 relaciones); `tsc --noEmit` y
  `npm run build` con `EXIT=0` (el dashboard pasa a rutas dinámicas al leer
  cookies). RPC verificada por SQL con *rollback*: reserva `cancelada` con motivo y
  usuario, comisión `anulada`, franja `disponible` y doble cancelación bloqueada.

**Fase 2 — Emails, QR de embarque, extras y cierre (`0012`/`0013`)**

- `resend@6` instalado. `utils/emails.ts` (`import 'server-only'`) lee
  `RESEND_API_KEY` en runtime: si falta, devuelve `{ enviado: false }` y **no rompe
  el build** ni el cobro. Plantilla en inglés con el **branding de la agencia**
  (`email_from`, `brand_logo_url`, `brand_color`, contactos de cliente) y el
  **QR de embarque**.
- Al confirmar el cobro, `finalizarReservaSiPagada` (`utils/stripe-pagos.ts`)
  envía la confirmación al cliente. Es idempotente gracias a
  `reservas.email_confirmacion_el` (`0013`), así que webhook y endpoint de cobro
  no duplican el email.
- `0012_fase2_qr_embarque.sql`: `reservas.checkin_token` (uuid único). El QR
  codifica `<origen>/checkin/<token>`; el portal `/client/[id]` muestra el pase
  cuando la reserva está `confirmada` y la página pública `/checkin/[token]`
  valida el pase para el capitán. `/dashboard/operacion` y `/dashboard/capitan`
  incluyen el validador `EscanerQrEmbarque` (pegar URL o escanear → check-in).
- `/dashboard/extras` reescrito con `app/actions/extras.ts` (Zod): proveedores de
  servicios y armadores crean/editan/eliminan sus extras vinculados a
  `empresa_proveedora_id`; la UI muestra el `%` de comisión leído de
  `config_plataforma.pct_comision_extras` (v3 §9.1). El catálogo global queda en
  solo lectura.
- `/dashboard/config` incorpora el editor de **políticas de cancelación**
  (`tramos` días → %, causas de fuerza mayor y texto legal) con
  `guardarPoliticaCancelacion` (Zod, v3 §8).
- `/dashboard/trabajadores` permite registrar/renovar documentos
  (`titulación náutica`, `certificado médico`, `seguro` con `caduca_el`) y asignar
  días libres por rango, con **alertas visuales a 30 y 7 días** y borrado de
  periodos (v3 §3.2). Acciones Zod en `app/actions/empresa.ts`.
- `tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 2 — Sesión multiempresa, dashboard por rol y rediseño (`0014`–`0016`)**

- **Causa raíz del “SIN EMPRESA ACTIVA”**: `handle_new_user()` creaba una fila en
  `usuarios` con `auth_id` y la membresía de Marc colgaba de otra fila con el mismo
  email y `auth_id = NULL`, así que `private.mi_usuario_id()` no encontraba
  membresías. `0014` fusiona los duplicados por email (reapuntando dependencias),
  `0015` deriva `usuarios.role` del puesto (`coordinador`, `capitan`…) y `0016`
  añade `public.vincular_perfil()` como auto-vinculación al iniciar sesión. El
  trigger es ahora idempotente y hay índice único por email.
- RLS: nueva política `membresias_propia_select` (siempre puedes leer tu propia
  membresía) y `empresas_miembro_select`. Verificado con el rol `authenticated` y
  los tokens de `marc.armador@boatingibiza.test` (coordinador en Marc) y
  `capitan@boatingibiza.test` (capitán en Marc).
- `app/dashboard/page.tsx` pasa a **Server Component**: usa
  `obtenerContextoSesion()`, redirige a `/dashboard/capitan` cuando el puesto es de
  tripulación y calcula los KPI por rol — armador: barcos activos, reservas de su
  flota, salidas de hoy y comisiones a liquidar; agencia: leads activos, franjas en
  TBC, reservas confirmadas y comisiones por cobrar; proveedor: extras y servicios.
  Desaparecen el texto fijo de IMA Club y el badge “ROL ACTIVO: AGENCIA”.
- **Branding Boating Ibiza**: `app/layout.tsx` (metadata + `viewport`), `/login`,
  `/register` y el tutorial usan el nombre de la plataforma; IMA Club queda solo como
  empresa en los datos.
- **Rediseño visual**: `globals.css` define la paleta mediterránea (navy `#0A2540`,
  turquesa `#0EA5E9`, aguamarina y champán), superficies de cristal, `fade-in-up`,
  `stagger`, hover elevado y respeto por `prefers-reduced-motion`;
  `DashboardShell`, el login y las tarjetas/tablas del dashboard usan ese sistema.
- `tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 2 — Contexto de sesión robusto y branding (`0017`)**

- **Causa raíz real del “SIN EMPRESA ACTIVA” en las cuentas de Marc**: aunque
  `0014`–`0016` dejaron los datos correctos, `obtenerContextoSesion()` seguía
  dependiendo de dos piezas frágiles: solo llamaba a `vincular_perfil()` cuando
  **no existía** fila en `usuarios` (no cuando existía pero sin membresías, el
  caso del perfil duplicado del trigger) y resolvía la empresa con un *embed* de
  PostgREST (`membresias ... empresas (id, nombre, tipos)`), de modo que un fallo
  del embed o del RLS de `empresas` devolvía `data = null` sin error visible.
- `0017_sesion_contexto_robusto.sql`:
  - `private.fusionar_perfiles(conservar, borrar, auth_id)` reapunta todas las
    dependencias (membresías, asignaciones, propinas, notificaciones…) y elimina
    el duplicado.
  - `public.vincular_perfil()` ahora fusiona también en el **Caso A**: el token
    apunta a un perfil sin membresías y existe otro perfil del mismo email con
    membresías. Sigue vinculando por email si falta `auth_id` y creando el
    perfil si no existe.
  - `public.mi_contexto_empresas()` (`SECURITY DEFINER`, `search_path = ''`,
    `EXECUTE` solo `authenticated`) devuelve `usuario_id`, `membresia_id`,
    `empresa_id`, `empresa_nombre`, `tipos[]`, `puesto`, `permisos` y `activo`
    en una sola llamada, sin embed y sin depender del RLS.
- `app/actions/sesion.ts`: llama **siempre** a `vincular_perfil()` (idempotente)
  y construye el contexto con `mi_contexto_empresas()`; los errores de las RPC ya
  no se silencian (`console.error`). El perfil se lee por `id`.
- `app/dashboard/page.tsx`: redirige a `/dashboard/capitan` por `puesto` **o**
  por `usuarios.role = 'capitan'`; los KPI de armador y de agencia se **suman**
  cuando la empresa tiene ambos tipos (v3 §3.1) y la agencia usa la clave
  `cobros` para no colisionar con la de armador.
- Branding y paleta: `/register` pasa al sistema mediterráneo (`surface`,
  `ibiza-*`, `gold-line`, orbes y transiciones) y `/dashboard/reports` deja de
  nombrar a IMA Club (“Rentabilidad global de tu empresa”).
- Generador de tipos: `parseReturn()` admite tipos con `:` (`arr:text`) cortando
  por el primer `:`; `scripts/schema-snapshot.txt` incluye
  `mi_contexto_empresas`. `utils/database.types.ts` regenerado.
- Verificación: `mi_contexto_empresas()` probada vía MCP con el rol
  `authenticated` y los JWT de `marc.armador@boatingibiza.test` (Marc ·
  armador · coordinador), `capitan@boatingibiza.test` (Marc · capitán) e IMA
  Club (agencia). KPIs de Marc bajo RLS: 8 barcos activos. `tsc --noEmit` y
  `npm run build` con `EXIT=0`.

**Fase 3 — Piloto: cron de TBC y limpieza de textos (`0018`)**

- `0018_cron_liberar_tbc.sql`: habilita `pg_cron` (`CREATE EXTENSION IF NOT
  EXISTS pg_cron WITH SCHEMA extensions;`; Supabase la instala finalmente en
  `pg_catalog`, versión 1.6.4) y programa el job
  `liberar-tbc-expirados-cada-minuto` con calendario `* * * * *`, que ejecuta
  `SELECT public.liberar_tbc_expirados();`. La migración es **idempotente**:
  recorre `cron.job` y hace `cron.unschedule(jobid)` antes de volver a crear el
  job, así que se puede reaplicar sin duplicar ejecuciones.
- Verificado vía MCP: `cron.job` con `active = true`, `database = postgres` y
  `username = postgres`; `cron.job_run_details` registra la primera ejecución
  con estado `succeeded` (runid 1). Ya no hace falta que nadie abra la app para
  liberar un TBC caducado.
- **Limpieza de textos de UI**: se retiran las referencias internas a la
  especificación (`v3 §…`) y las rutas técnicas de los textos visibles en
  Acuerdos, Comisiones, Política de cancelación, Extras, Productos,
  Trabajadores, Vista capitán (propinas) y el validador de QR (`/checkin/…` →
  “Escanea el QR del pase o pega aquí su enlace”).

**Fase 3 — Franjas horarias por armador (`0019`)**

- `0019_franjas_horarias_por_armador.sql`: índice único `(empresa_id, clave)`
  para las franjas propias (el catálogo global ya tenía el suyo), índice
  `(empresa_id, hora_inicio)` y política
  `franjas_horarias_agencia_autorizada_select` para que una **agencia con
  acuerdo** lea las franjas de su armador (misma lógica que
  `barcos_agencia_autorizada_select`).
- Verificado vía MCP con `SET LOCAL ROLE authenticated` y los JWT de Marc e IMA
  Club: Marc crea, edita y borra sus franjas; IMA Club ve las de Marc y el
  catálogo, y su INSERT queda bloqueado por RLS (`42501`).
- `app/actions/franjas.ts` (Zod): `listarMisFranjas`, `listarFranjasCatalogo`,
  `crearFranja`, `actualizarFranja`, `eliminarFranja` y
  `consultarFranjasDisponibles({ barcoId })`. La `clave` (`HH:MM-HH:MM (Nombre)`)
  se calcula en el servidor, así que siempre coincide con
  `disponibilidad.clave_franja` y con el motor de TBC; los errores `23505`
  (duplicado) y `42501` (permisos) se traducen a mensajes de negocio.
- UI: tarjeta **“Horarios y Franjas de Salida”** en `/dashboard/config`
  (`config/FranjasHorarias.tsx`), visible solo si la empresa activa es armador
  (o admin): alta, edición y borrado con puerto, horas y duración calculada, más
  el catálogo de plataforma como referencia.
- Propuestas, Calendario y Tarifas leen ya las **franjas reales**: propuestas y
  calendario usan `consultarFranjasDisponibles` para el barco seleccionado (con
  `FRANJAS_POR_DEFECTO` como respaldo) y Tarifas deriva las duraciones (3,5 h,
  4 h, 7 h, 8 h…) y los puertos de las franjas propias y del catálogo.
  `getDurationFromTimeSlot` calcula la duración a partir de las horas reales de
  la clave.

**Fase 3 — Portal público: hidratación (#418) y cobro con tarjeta**

- **Error #418 (hydration mismatch) en `/client/[id]`**: `PortalCliente.tsx`
  formateaba horas con `toLocaleTimeString('es-ES')` **sin zona horaria** (el
  servidor de Vercel renderiza en UTC y el navegador en Europe/Madrid) y decidía
  la vigencia del TBC con `new Date()` durante el render. Nuevo módulo
  `app/client/[id]/formato.ts` con `formatearEuros`, `formatearFecha` y
  `formatearHora`: fijan `timeZone: 'Europe/Madrid'`, interpretan las fechas
  `YYYY-MM-DD` al mediodía UTC (ningún desplazamiento cambia el día) y
  normalizan los espacios no separables de `Intl`, así el HTML del servidor y el
  primer render del cliente coinciden byte a byte. La vigencia del TBC se
  compara con el reloj del navegador solo **después de montar** (`useEffect`),
  no durante el render.
- **Flujo de cobro en `PagoUnico.tsx`**: `handleSubmit` hace `preventDefault()` +
  `stopPropagation()`, valida el PaymentElement con `elements.submit()`, llama a
  `stripe.confirmSetup({ elements, redirect: 'if_required' })`, extrae
  `setupIntent.id` y `setupIntent.payment_method` y hace
  `POST /api/stripe/cobrar`; los errores se muestran en una alerta roja visible
  (`role="alert"`) y al completarse se llama a `onPagado()` y a
  `router.refresh()`. El bloque `try/catch/finally` evita que el botón se quede
  bloqueado en “Procesando pago…”.
- **`crearSetupIntentPago`** (`app/client/[id]/actions.ts`): `stripe@23`
  (OpenAPI v2602) ya **no acepta** `payment_method_types` en el SDK y
  `allowed_payment_method_types` es **excluyente** con `automatic_payment_methods`
  (Stripe devuelve *“You may only specify one of these parameters”*). Se envía
  únicamente `allowed_payment_method_types: ['card']`, `usage: 'off_session'` y la
  metadata de la propuesta. Resultado: Stripe solo ofrece tarjeta (sin Apple Pay,
  Bancontact ni iDEAL en dominios sin registrar, que además no se pueden clonar
  entre cuentas Connect) y se devuelve el `clientSecret` a Elements.

**Fase 3 — Pago atómico de la propuesta (migración `0020`)**

- **Regla de negocio v3 §5.1–§5.2 y §6.2** («sin depósito pagado no hay
  confirmación»): pulsar “Aceptar propuesta” ya no crea nada. El portal muestra el
  desglose y despliega el formulario de pago único **sin mutar** propuesta,
  reserva ni TBC. La reserva nace solo cuando Stripe ha cobrado.
- `0020_fase3_pago_atomico_propuesta.sql`:
  - Nueva RPC **`public.confirmar_pago_propuesta(p_propuesta_id, p_pagos jsonb)`**
    (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` solo `service_role`). En
    una sola transacción: valida TBC vigente y que la franja no esté retenida por
    otra agencia, crea la reserva **`confirmada`**, guarda `lineas_reserva` desde
    `private.lineas_propuesta`, registra un `pagos` `completado` por línea (con
    `stripe_payment_intent_id`, `application_fee`, `comision_stripe` y
    `stripe_ids`), pasa la franja a `reservado`, marca la propuesta `aceptada`,
    recalcula `total_price` = pago inicial + saldo, crea la comisión `pendiente`
    desde `acuerdos_agencia` (v3 §7) y notifica a la agencia.
  - Es idempotente por `proposal_id` (`FOR UPDATE` sobre la propuesta): si la
    reserva ya está `confirmada`/`en_curso`/`completada`/`pagada` devuelve los
    totales con `ya_confirmada = true` sin volver a cobrar; una reserva heredada
    en `pendiente_pago` se confirma con los cargos nuevos.
  - Rechaza el cobro si los cargos no cubren el pago inicial o si falta el pago
    de alguna línea (doble barrera antes de aceptar la propuesta).
  - **Se elimina `public.aceptar_propuesta(uuid)`**, que creaba la reserva en
    `pendiente_pago` y bloqueaba la franja antes de cobrar (reservas sin pagar si
    el cliente abandonaba la pantalla).
- **`/api/stripe/cobrar`** reescrito con el orden obligatorio: (1) validar la
  propuesta y el TBC vigente, (2) leer las líneas con `desglose_propuesta`,
  (3) *direct charges* por cuenta Connect y (4) solo si todos los cargos han ido
  bien, llamar a `confirmar_pago_propuesta`. Si un cargo falla se reembolsan los
  anteriores; si la RPC falla se reembolsan todos los cargos. En ambos casos la
  propuesta sigue sin reserva y el TBC expira solo (§5.2). Los intentos fallidos
  se auditan en `pagos` con `reserva_id = NULL`.
- **Webhook `/api/webhooks/stripe`**: sigue marcando los `pagos` y actúa solo como
  respaldo idempotente de la confirmación (busca la reserva por `proposal_id` si
  el cargo aún no tiene `pagos`). Nunca crea la reserva ni acepta la propuesta.
- **`PortalCliente.tsx`**: desaparece el botón “Aceptar propuesta”; en su lugar el
  cliente pulsa “Pagar X € y confirmar”, que despliega `PagoUnico` mientras el TBC
  esté vigente. Si la retención ha caducado, se informa de que no se ha hecho
  ningún cargo. Se mantiene el aviso de TBC y la confirmación con QR de embarque.

**Fase 3 — Hardening de seguridad (rutas por rol, rate limiting y cabeceras)**

- **Protección estricta de rutas por rol en servidor** (v3 §3.2–§3.3):
  - `utils/sesion.ts` centraliza las reglas puras (`resolverAccesoRuta`,
    `normalizarRuta`, `esRutaVistaCapitan`, `tienePermisoFinanciero`,
    `esEmpresaDeUnSoloTipo`) y las listas `RUTAS_SOLO_ARMADOR` (capitán, flota,
    tarifas, trabajadores, acuerdos) y `RUTAS_SOLO_AGENCIA` (leads y productos;
    `/dashboard/clients` salió de la lista con la migración `0049`). El
    administrador de plataforma nunca queda restringido.
  - Reglas: capitán/tripulación **sin** `permisos.ver_comisiones === true` → solo
    `/dashboard/capitan`; empresa con un único tipo `agencia` → fuera de las rutas
    de armador; empresa con un único tipo `armador` → fuera de leads y productos
    (desde `0049` sí entra en Clientes, Propuestas y Reservas en modo flota
    global). Destinos: tripulación → `/dashboard/capitan`; agencia/armador sin
    permiso → `/dashboard`; sin sesión → `/login`.
  - `app/actions/sesion.ts` expone `verificarAccesoRuta(ruta)` y
    `obtenerContextoConGuard()`. `proxy.ts` (Next 16 renombró `middleware` a
    `proxy`) copia `request.nextUrl.pathname` en la cabecera `x-pathname`, y el
    layout del dashboard —que no recibe el pathname— la lee con `headers()` para
    bloquear el acceso directo por URL a cualquier pantalla. Los `layout.tsx` de
    segmento de las 8 rutas sensibles refuerzan el guard al navegar.
- **Rate limiting en memoria** (`utils/rate-limit.ts`, `server-only`, ventana fija
  por clave con poda del mapa): `/api/stripe/cobrar` 10 intentos/5 min por IP y
  5/10 min por propuesta (HTTP 429 + `Retry-After`); `crearSetupIntentPago`
  10/10 min por IP y por propuesta; `enviarMensajeCliente` 20/5 min por IP y
  30/5 min por propuesta. Cierra la deuda de §6.6.
- **Empresa activa explícita en las altas** (`app/actions/registros.ts`, Zod +
  `ResultadoAccion`): `crearBarco` (`empresa_id`), `crearCliente`
  (`agencia_propietaria_id`), `crearLead` (`agencia_id`) y `crearPropuesta`
  (`agencia_id`) resuelven la empresa activa de la cookie en el servidor y las
  páginas Flota, Clientes, Leads y Propuestas las usan en vez de `insert` desde el
  navegador. Cierra §6.4 #13.
- **Retirado el botón manual “Convertir a Reserva”** de `/dashboard/proposals`:
  creaba una reserva `pendiente_pago` y marcaba la propuesta `aceptada` sin cobro.
  En su lugar, “Enviar al cliente” copia el enlace del portal, donde
  `confirmar_pago_propuesta` crea la reserva confirmada tras el pago.
- **Cabeceras HTTP** (`next.config.ts`, `source: '/:path*'`):
  `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` y `Permissions-Policy`
  restrictiva (`camera`, `microphone`, `geolocation` y `usb` apagados; `payment`
  solo `self`). ✅ Ampliadas en la **Fase 8** con `Strict-Transport-Security` y
  `Content-Security-Policy` (ver §6.2); el endurecimiento con *nonces* queda en
  §6.6.
- Verificación: 16 casos de la tabla de rutas probados con Node (`tsc`-strip),
  `tsc --noEmit` y `npm run build` con `EXIT=0` (el build registra
  `ƒ Proxy (Middleware)`).

**Fase 3 — Rediseño visual «Superyacht Charter» y cierre del piloto**

- **Sistema visual luminoso de lujo** (`app/globals.css`, `app/layout.tsx`):
  - `@theme` con la nueva paleta (`--color-lux-*`): marfil/arena (`#FBF9F5` /
    `#F8FAFC`), tinta (`#0F172A` / `#334155`), azul marino abisal (`#071A2F`),
    turquesa Ibiza (`#0EA5E9` / `#0284C7`) y oro champán (`#C59B27`). Los tokens
    `ibiza-*` se conservan como alias para no romper componentes antiguos.
  - `body` claro con degradado marfil + orbes suaves, `color-scheme: light`,
    `themeColor` `#F8FAFC` y tipografía editorial `--font-display` (serif del
    sistema) para la marca y los títulos.
  - Componentes: `.surface` (tarjeta blanca con borde `rgba(15,23,42,.08)` y
    sombra elevada), `.card-luxury` / `.card-luxury-hover` (elevación sutil +
    brillo de borde turquesa→champán), `.gold-line`, `.lux-eyebrow`,
    `.lux-pill`, `.sidebar-lux` (marino con retícula turquesa/champán) y barras de
    desplazamiento claras/oscuras.
  - Micro-animaciones: `animate-fade-in-up`, `animate-scale-in`, `.stagger`,
    `.float-slow`, `.shimmer` y transiciones de estado; todas desactivadas con
    `prefers-reduced-motion`.
- **`DashboardShell`**: sidebar marino con marca en serif, filete de oro, selector
  de empresa y menú con barra activa turquesa→champán; cabecera blanca translúcida
  y área de contenido marfil (`.dashboard-content`). Contraste revisado: blanco y
  arena sobre marino; tinta `#0F172A` / `#334155` sobre superficie clara.
- **Dashboard de inicio**: cabecera editorial y tarjetas KPI `.card-luxury` con
  **barra de acento por KPI** (turquesa operativa / champán dinero), iconos en
  pastilla con anillo, valor en tipografía display y tabla de próximas salidas en
  blanco.
- **`/login`**: tarjeta blanca con filete turquesa→champán, marca en serif, inputs
  claros con foco turquesa y CTA degradado con glow.
- **Portal público `/client/[id]` + `PagoUnico`**: superficie marfil con tarjetas
  blancas, total en champán, CTA degradado, chat con burbujas marino/gris claro,
  Stripe Elements en tema `stripe` (claro) y estados de error/pago en rose/emerald
  suaves.
- **Pase de embarque `/checkin/[token]`**: tarjeta blanca con cabecera en el color
  de marca de la agencia (turquesa por defecto) y estados válido/caducado en
  verde/ámbar suaves.
- **Puente temporal de tema**: las pantallas internas que aún usan utilidades del
  tema oscuro (`bg-white/5`, `text-white`, `border-white/10`, `bg-[#0f172a]`…​) se
  remapean dentro de `.lux-legacy` (superficie, bordes y texto neutro), que se
  aplica al área de contenido del dashboard y a `/register`; se conserva el texto
  blanco en botones y paneles de color sólido. La migración definitiva de esas
  pantallas queda para Fase 4.
- **Cierre del piloto**: Fase 3 marcada como **completada** el 2026-12-01; la
  verificación E2E con Stripe de test sigue listada en §6.4 para el arranque del
  piloto real.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 4 — Autoservicio: panel admin, altas y guía por rol**

- **`app/actions/admin.ts`** (Zod + `supabaseAdmin`, reservado a
  `usuarios.role = 'admin'`):
  - `crearEmpresaPlataforma`: crea la empresa (nombre, `tipos[]`, datos fiscales,
    branding y contactos), su `config_armador` si incluye `armador` y una
    `politicas_cancelacion` inicial (tramos 30/15/7/0 y causas de fuerza mayor,
    editables después en `/dashboard/config`).
  - `crearUsuarioYMembresia`: `auth.admin.createUser({ email_confirm: true })`,
    asegura `public.usuarios` y vincula la membresía N:M con puesto y permisos.
    Si el email ya existía reutiliza el usuario y solo añade la membresía.
  - `crearAcuerdoGlobal`: vincula cualquier agencia con cualquier armador
    (`flota_completa`, `pct_comision`, `base_comisionable`), idempotente por
    pareja (actualiza si ya existe).
  - `actualizarConfigPlataforma`: edita `tasa_reserva`,
    `pct_comision_extras` y `quien_asume_stripe` de `config_plataforma`.
- **`utils/altas.ts`** (`server-only`): `crearOEncontrarUsuario` (alta en Auth,
  vinculación con `handle_new_user`, búsqueda paginada en Auth si el email ya
  existía, elevación de rol **solo** desde `cliente`), `asegurarMembresia`
  (upsert por `(usuario_id, empresa_id)`) y `rolDesdePuesto` (tripulación →
  `capitan`, oficina/comercial → `coordinador`).
- **`app/actions/empresa.ts` → `invitarOCrearColaboradorEmpresa`**: el
  coordinador de la empresa activa (permiso `asignar_trabajadores`, nunca
  tripulación) da de alta capitanes, marineros, comerciales o coordinadores
  desde `/dashboard/trabajadores`, sin SQL.
- **Panel `/dashboard/admin`**: `layout.tsx` de guardia (redirige a `/dashboard`
  si `usuarios.role !== 'admin'`) y 3 pestañas en el sistema *Superyacht Charter*:
  **Empresas** (listado con `tipos[]`, estado de Stripe Connect y miembros, más
  formulario de alta), **Usuarios y accesos** (formulario de usuario/membresía y
  accesos por empresa) y **Parámetros y acuerdos** (editor de `config_plataforma`,
  creador de `acuerdos_agencia` y listado de acuerdos activos). El enlace
  “Administración” aparece en el sidebar solo si `esAdminPlataforma`.
- **`TutorialModal`** reescrito: detecta el rol activo (`admin`, `agencia`,
  `armador`, `capitan`, `proveedor_servicios`), muestra un recorrido paso a paso
  con enlaces directos a cada pantalla del flujo, progreso turquesa→champán y
  botón flotante de ayuda para reabrirlo (clave `ima_tutorial_seen:<rol>`).
- **Responsive**: `globals.css` añade scroll horizontal táctil en tablas,
  objetivos táctiles ≥44 px con `pointer: coarse` y ajustes de tipografía de
  tabla en móvil (≤640 px) y tablet (768–1279 px); el panel usa grids que
  colapsan y tablas con `overflow-x-auto` y `min-w` controlado.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 4 — Contraste limpio en formularios y modales internos (`globals.css`)**

- **Síntoma**: dentro de `.lux-legacy` (área de contenido del dashboard y
  `/register`) los `<select>`, `<option>`, `<input>` y `<textarea>` seguían
  pintando fondo oscuro (`bg-slate-900`, `bg-[#0f172a]`, `bg-slate-950`,
  `bg-black/…`) mientras el puente de tema ya había remapeado su texto a tinta
  oscura → letra negra sobre caja negra.
- **Controles forzados** (con `!important` para ganar a las utilidades de
  Tailwind aplicadas en el propio elemento):
  `.lux-legacy input:not([type='checkbox']):not([type='radio'])`, `select`,
  `option` y `textarea` → `background-color: #ffffff`, `color: #0f172a`,
  `border-color: rgba(15, 23, 42, 0.16)` y `color-scheme: light`. Los
  placeholders pasan a `#64748b`, los `<option>` nativos se pintan en blanco
  (seleccionado/hover en `#e0f2fe`), el foco usa el anillo turquesa del sistema
  (`rgba(2,132,199,.55)` + halo), el autocompletado de Chrome mantiene el fondo
  blanco y los campos `disabled` quedan en `#f1f5f9` con texto `#64748b`.
- **Modales y tarjetas internas**: `bg-[#0f172a]` (y variantes `/70`–`/95`),
  `bg-[#0B1120]`, `bg-[#111827]`, `bg-[#1e293b]` (+`/90`), `bg-slate-900`,
  `bg-slate-950`, `bg-slate-800` y los `bg-ibiza-*` oscuros se muestran ahora
  como superficie **blanca limpia** con borde sutil
  `rgba(15, 23, 42, 0.12)`; las piezas secundarias (`bg-slate-900/50`, `/60`,
  `bg-slate-800/50`, `/60`) usan tinte `#f8fafc` y las burbujas `bg-slate-700`,
  `#eef2f7`. Se remapean también `border-slate-600/700/800/900` y
  `divide-slate-*` a bordes sutiles.
- **Coherencia del puente**: `bg-slate-900/800/700` salen de la lista de paneles
  con texto blanco legítimo (ya son claros), así ningún contenedor remapeado se
  queda con texto blanco sobre blanco. Los botones y paneles de color sólido
  (azul, esmeralda, ámbar, rojo, degradados) conservan su texto blanco.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 4 — Motor de automatizaciones ARM e incidencias operativas (`0021`)**

- **`0021_fase4_motor_automatizaciones_arm.sql`**:
  - `public.automatizaciones_log` (`id`, `tipo_evento`, `entidad_tipo`,
    `entidad_id`, `destinatario_email`, `estado`, `detalle` jsonb,
    `ejecutado_el`) con **índice único `(tipo_evento, entidad_id)`**: ninguna
    alerta ni recordatorio puede ejecutarse dos veces para la misma entidad.
    RLS cerrado (`REVOKE ALL` a `anon`; `SELECT` solo admin de plataforma) y
    escritura reservada a la service role / funciones `SECURITY DEFINER`.
  - `public.arm_detectar_alertas_operativas()` (`SECURITY DEFINER`,
    `search_path = ''`, `EXECUTE` solo `service_role`), idempotente vía
    `ON CONFLICT (tipo_evento, entidad_id) DO NOTHING`:
    1. reservas `confirmada` que zarpan en **≤ 48 h** sin
       `assigned_captain_id` → notificación urgente a los coordinadores del
       armador (fallback: todos los miembros activos);
    2. `documentos_trabajador` a **30 días** (`documento_30d`), **7 días**
       (`documento_7d`) o ya vencidos (`documento_vencido`) → aviso a los
       coordinadores de la empresa del trabajador;
    3. bloqueos `tbc` con menos de **15 minutos** de `expires_at` → aviso a
       todos los usuarios activos de la agencia propietaria.
    Cada alerta registra `detalle` (barco, fecha, franja, documento, etc.) y el
    número de `notificados`.
  - Helpers en el esquema `private`: `arm_usuarios_empresa()` (coordinadores con
    fallback a todos los activos) y `arm_notificar_empresa()`.
  - Job `pg_cron` **`arm-alertas-operativas-cada-15m`** (`*/15 * * * *`) con
    `cron.unschedule` previo: reaplicar la migración no duplica ejecuciones.
  - `incidencias` gana `tipo` (`meteorologia`, `averia`, `retraso_cliente`,
    `otro`), `es_fuerza_mayor` y `updated_at`, conservando `description` /
    `reservation_id` por compatibilidad (§6.6). Se añade índice
    `(reservation_id, created_at DESC)`.
- **Verificación vía MCP**: `cron.job` con el job activo, primera ejecución crea
  **1** alerta (`salida_sin_capitan_48h` de la reserva del 2026-12-02) y la
  segunda devuelve **0** con el mismo total en `automatizaciones_log`.
- **`utils/emails.ts`**: dos plantillas nuevas en inglés con el branding de la
  agencia y degradación elegante sin `RESEND_API_KEY`:
  `enviarRecordatorioPreCharter24h` (fecha, hora, **puerto**, **saldo pendiente
  a abonar en puerto** y QR de embarque) y `enviarSeguimientoPostCharter24h`
  (agradecimiento + invitación a valorar la experiencia por email). Loader común
  con service role (`cargarContextoReservaArm`) que calcula el saldo con
  `total_price − pagos completados`.
- **`GET /api/cron/arm-emails`** (`runtime = 'nodejs'`, `maxDuration = 60`):
  reservas `confirmada` de **mañana** → recordatorio; `completada` de **ayer** →
  seguimiento (fechas en `Europe/Madrid`). Autorización por
  `Authorization: Bearer ${CRON_SECRET}` (o sesión admin si el secreto no
  existe). Cada envío se **reclama** insertando en `automatizaciones_log` con
  `estado = 'pendiente'` (el índice único evita duplicados); luego se actualiza
  a `ejecutado`/`error` con `destinatario_email`, `email_id` y `motivo`. Los
  errores se reintentan en la pasada siguiente. `vercel.json` programa
  `0 9 * * *` (09:00 UTC).
- **`app/actions/incidencias.ts`** (Zod + `ResultadoAccion`):
  `abrirIncidencia` valida acceso con RLS (`private.reserva_accesible`), exige
  armador/agencia/equipo asignado/admin, guarda la incidencia con el cliente de
  sesión y **enruta** la notificación a la agencia propietaria y al armador con
  service role (la tabla `notificaciones` solo permite insertar para uno mismo).
  Registra `incidencia_abierta` en `automatizaciones_log`. `resolverIncidencia`
  solo permite cerrar al admin, al armador o a su coordinador (`status =
  'resuelta'`, `resolved_by`) y avisa al autor. Constantes compartidas en
  `utils/incidencias.ts`.
- **UI**: `ReportarIncidenciaModal` compartido (tipo, descripción, marca de
  fuerza mayor) integrado en `/dashboard/operacion` y `/dashboard/capitan`.
  `/dashboard/admin` añade la pestaña **“Automatizaciones ARM”** con las 4
  automatizaciones activas y los últimos 40 eventos de `automatizaciones_log`
  (evento, detalle, destinatario y estado).
- Tipos regenerados (`npm run db:types`: 38 tablas, 14 funciones), snapshot
  actualizado y `npx tsc --noEmit` + `npm run build` con `EXIT=0`.

**Fase 4 — Embudo público de captación de leads y conversión asistida**

- **Formulario público `/inquire/[agenciaId]`** (v3 §3.3 y §5.2 paso 1):
  - `app/inquire/[agenciaId]/page.tsx` es un Server Component `force-dynamic` que
    lee con `supabaseAdmin` **solo** `empresas.nombre`, `brand_logo_url` y
    `brand_color`, y exige que la empresa sea de tipo `agencia` (`notFound()` en
    cualquier otro caso). No hay políticas `anon`.
  - `FormularioCaptacion.tsx` (cliente) pide nombre, email, teléfono/WhatsApp,
    fecha deseada, nº de invitados, franja preferida (`Full Day`, `Morning`,
    `Afternoon`, `Sunset`), notas y consentimiento RGPD, con estética
    *Superyacht Charter*, el color de marca de la agencia y un campo trampa
    anti-bot.
  - `actions.ts` → `enviarSolicitudLead` (Zod + `utils/rate-limit.ts`: 5/10 min por
    IP y 120/h por agencia): inserta en `leads` con `agencia_id` explícito
    (`source = 'formulario_web'`, estado `nuevo`, franja en `duracion`) y crea una
    `notificaciones` (`type = 'nuevo_lead'`) por cada miembro activo de la agencia
    con la service role (la RLS solo permite insertar para uno mismo).
- **CRM `/dashboard/leads`**:
  - Tarjeta superior con el **enlace público de captación** de la empresa activa
    (`/inquire/<empresaActiva.id>`), botón *Copiar enlace* y *Abrir*, pensada para
    Instagram, web y WhatsApp.
  - Cada lead abre el drawer **“Convertir a Propuesta”**
    (`components/ConvertirPropuestaDrawer.tsx`): fecha, franja real del armador
    (`consultarFranjasDisponibles`), barco disponible (`consultarBarcosDisponibles`,
    con la flota bajo RLS como respaldo), precio base (tarifa de temporada real vía
    `utils/pricing`), margen de agencia y mensaje editable.
  - Botón **“Sugerir con IA”** → `app/actions/leads.ts → sugerirPropuestaParaLead`:
    **no guarda nada**; elige franja y barco por capacidad/presupuesto, aplica la
    tarifa real y redacta el mensaje con `OPENAI_API_KEY` (o `DEEPSEEK_API_KEY`) y,
    si no hay clave, con una plantilla basada en los datos reales.
  - **“Crear propuesta y bloquear TBC”** → `convertirLeadAPropuesta`: busca o crea
    el cliente (`crearCliente`, con `consentimiento_rgpd` cuando viene del
    formulario), crea la propuesta (`crearPropuesta` con `base_price` + margen),
    llama a `crearTbc` y, si el bloqueo falla, deshace la propuesta; marca el lead
    `convertido`, lo vincula a `client_id` y devuelve el enlace del portal
    (`/client/<propuestaId>`) con el mensaje listo para copiar.
  - `utils/leads.ts` centraliza franjas preferidas, `franjaDePreferencia()` y los
    tipos `SugerenciaPropuesta` y `ConversionLeadResultado`.
  - Se retira el botón “Auto-Propuesta”, que creaba la propuesta sin revisión del
    agente; el endpoint `/api/generate-proposal` queda como legado.
  - Botón **“Analizar”** (ancla `data-seccion-tour="asistente-ia"`) →
    `POST /api/generate-message`. El lead viaja normalizado
    (`leadParaAnalisis` en `app/dashboard/leads/page.tsx` pasa a `undefined` los
    campos opcionales nulos de Supabase) y el `leadSchema` del endpoint valida con
    `.nullish()` para los textos (nombre, apellidos, email, teléfono, origen,
    proveniencia, referido, notas, idioma, fecha, franja) y con
    `z.union([z.number(), z.string()]).nullish()` para `budget`/`personas`/`guests`,
    de modo que un lead con columnas vacías ya no devuelve
    `Invalid input: expected string, received null`. Los errores de Zod se
    responden con el campo que falló (`lead.campo: mensaje`) y la página muestra el
    motivo legible en un toast. `/api/generate-proposal` (legado) aplica el mismo
    criterio `.nullish()` y usa el nombre de respaldo «Cliente sin nombre».

**Fase 4 — Teléfonos internacionales en captación y CRM**

- `utils/telefonos.ts` (nuevo, sin `server-only` porque lo usan componentes de
  cliente): `PREFIJOS_TELEFONO` (`+34 ES`, `+44 UK`, `+33 FR`, `+49 DE`, `+39 IT`,
  `+1 US`, `+41 CH`, `+31 NL`, `+593 EC` y «+… Otro»), `componerTelefono(prefijo,
  numero)`, `separarTelefono(valor)` (rellena el selector al editar),
  `limpiarTelefono` (solo `+` inicial y dígitos) y `esTelefonoInternacionalValido`
  (`+` y 7–20 caracteres, formato E.164).
- **Captación pública** `/inquire/[agenciaId]`: `FormularioCaptacion.tsx` muestra
  el selector de prefijo junto al campo de teléfono y envía el número ya
  compuesto (`+34600000000`); `actions.ts` valida con Zod
  (`telefonoSchema` + `refine(esTelefonoInternacionalValido)`) y guarda el número
  limpio en `leads.phone` (también en la notificación interna).
- **CRM**: `app/actions/registros.ts` aplica el mismo criterio a `crearCliente` y
  `crearLead` (`telefonoOpcional`: vacío o internacional válido) y normaliza lo
  que se guarda; `/dashboard/clients` y `/dashboard/leads` añaden el selector de
  prefijo en sus modales (al editar un cliente se separa el teléfono guardado
  entre prefijo y número).
- `app/actions/leads.ts → convertirLeadAPropuesta` normaliza el teléfono del lead
  (`normalizarTelefono`: `00…` → `+…`, nacional → `+34…`) antes de crear el
  cliente, así los leads anteriores a la Fase 4 sin prefijo no se rechazan.

**Fase 4 — Tasa de plataforma configurable en monto fijo o porcentaje (`0022`)**

- `0022_fase4_tasa_plataforma_flexible.sql`: `config_plataforma` gana
  `tipo_tasa_reserva text NOT NULL DEFAULT 'fijo'` (CHECK `fijo|porcentaje`) y
  `pct_tasa_reserva numeric(5,2) NOT NULL DEFAULT 0` (CHECK 0–100), con
  `COMMENT` en ambas columnas.
- `private.lineas_propuesta(uuid)` recalcula la línea `tasa_plataforma` leyendo
  `config_plataforma`:
  - `fijo` → `ROUND(tasa_reserva, 2)` (los 20 € del piloto);
  - `porcentaje` → `ROUND((precio_base_barco + margen_agencia) * pct_tasa_reserva
    / 100, 2)` y concepto `Tasa de plataforma (2.50 % de la base)`.
  `public.desglose_propuesta(uuid)` es un wrapper SQL de esa función y hereda el
  cálculo; el `%s` del concepto usa el `numeric(5,2)` (la máscara
  `to_char(… 'FM999990.##')` no es válida y redondeaba 2,5 a «3»).
- **Panel admin** → pestaña **Parámetros y acuerdos** (`PanelAdmin.tsx`): selector
  *Monto fijo (€)* / *Porcentaje (%)*, valor editable en vivo y previsualización
  con el ejemplo de v3 §6.3 (barco 1.000 € + 50 € de margen). Constantes
  `TIPOS_TASA_RESERVA` en `utils/admin.ts`; `actualizarConfigPlataforma`
  (`app/actions/admin.ts`) valida con Zod (`tipoTasaReserva`, `pctTasaReserva`) y
  hace upsert de las dos columnas nuevas.
- **Verificación vía MCP** con `public.desglose_propuesta(...)` sobre una
  propuesta de 1.400 € (depósito 30 %) más 50 € de margen: modo `fijo` →
  depósito 420,00 € + tasa 20,00 €; modo `porcentaje` 2,50 % → depósito 420,00 €
  + tarifa 50,00 € + tasa **36,25 €** (=(1.400+50)·2,5 %), ambos al céntimo. La
  configuración quedó restaurada en `fijo` / 20,00 € / 0 %.
- Tipos regenerados (`npm run db:types`), snapshot actualizado, `npx tsc
  --noEmit` y `npm run build` con `EXIT=0`.

**Fase 4 — Experiencia de usuario: itinerario, tour con spotlight y 3D Secure**

- **`app/dashboard/components/ItinerarioCalendar.tsx`** (nuevo, cliente y
  reutilizable): itinerario tipo Google Calendar con estética *Superyacht
  Charter* (marfil, tarjetas blancas, acentos turquesa/champán).
  - Alcance **Mes** (cuadrícula completa de 5–6 semanas con navegación ‹ › y
    botón **Hoy**) y **Semana** (7 días detallados con las salidas ordenadas por
    hora). La semana empieza en lunes.
  - Eventos clicables (`EventoItinerario`: barco, horario, franja, cliente,
    pasajeros, estado, empresa y detalle) que abren un **panel de resumen
    rápido**; colores por estado (`confirmada`, `en_curso`, `completada`,
    `cancelada`, `pendiente_pago`) y leyenda inferior. `+N más` salta a la
    semana del día.
  - **Aislamiento financiero (v3 §3.2)**: el tipo de evento no transporta
    comisiones ni márgenes y los importes solo se pintan con
    `permitirImportes`; la Vista capitán nunca lo activa.
  - Fechas tratadas siempre como `YYYY-MM-DD` construidas en local y el “hoy”
    se resuelve en `useEffect`, así el HTML del servidor y del navegador
    coinciden (sin #418). Soporta `onRangoCambio(inicio, fin)` para cargar por
    rango y `onVerDia(fecha)` para abrir el detalle del día.
  - Exporta también `ToggleVistaItinerario` (**`Lista` | `Calendario`**), la
    píldora reutilizable con `data-tour` para el tour guiado.
- **`utils/operacion.ts`**: helper `horasDeClaveFranja('HH:MM-HH:MM (Nombre)')`
  para que Reservas pinte el horario desde `reservas.clave_franja`.
- **Puntos de entrada del itinerario**:
  - `/dashboard/reservations` (agencia/armador): toggle en la cabecera; el
    calendario recibe todas las reservas cargadas con importe total y cliente.
  - `/dashboard/operacion` (armador): el calendario carga el rango visible con
    `operacion_salidas` día a día en lotes de 7 llamadas paralelas; “Ver el día
    completo” fija la fecha y vuelve a la lista. Sin precios.
  - `/dashboard/capitan`: `p_solo_asignadas: true`, sin importes ni comisiones.
- **`DashboardShell.tsx`**: atributos `data-tour` en el selector de empresa
  (`empresa`), el contenedor y cada enlace del menú (`nav`, `nav-<clave>`), el
  botón de menú móvil (`menu-movil`), notificaciones (`notificaciones`), el
  avatar (`perfil`), cerrar sesión (`cerrar-sesion`) y el área de contenido
  (`contenido`).
- **`TutorialModal.tsx` reescrito como tour interactivo con spotlight**:
  - Pasos por rol (`admin`, `agencia`, `armador`, `capitan`,
    `proveedor_servicios`) definidos como `{ objetivo, titulo, descripcion,
    icono }`, donde `objetivo` es el `data-tour` del elemento real.
  - Al abrir o cambiar de paso hace `scrollIntoView` suave, mide el elemento y
    dibuja **cuatro paneles atenuados** alrededor más un recuadro turquesa con
    halo champán; la tarjeta flotante (con *Paso X de Y*, barra de progreso,
    **Anterior**, **Siguiente** y **Entendido** en el último paso) se coloca
    debajo o encima del elemento y se mantiene dentro de la ventana.
  - Se recalcula en `resize`/`scroll`, cierra con `Escape` o “Saltar guía” y
    recuerda la visita en `localStorage` (`ima_tutorial_seen:<rol>`). Si el
    elemento no está visible (sidebar plegado en móvil) muestra la tarjeta
    centrada con un aviso. El botón flotante de ayuda lo reabre.
- **3D Secure en el cobro con tarjeta** (`app/api/stripe/cobrar/route.ts` y
  `app/client/[id]/PagoUnico.tsx`):
  - Los PaymentIntent se crean con `confirm: true` y
    `automatic_payment_methods: { enabled: true }` (**sin**
    `allow_redirects: 'never'`); `stripe@23` ya no admite
    `payment_method_types` en el SDK. Así el banco puede responder
    `requires_action`.
  - Cuando una línea queda en `requires_action`, el endpoint responde
    `{ requiresAction: true, acciones: [{ paymentIntentId, clientSecret,
    stripeAccount, empresa, importe }], cobrosCompletados }` y audita el intento
    en `pagos` con `status = 'pendiente'`. Todavía no se ha cobrado nada.
  - `PagoUnico.tsx` completa la autenticación con
    `stripe.handleNextAction({ clientSecret })` usando una instancia de
    Stripe.js por cuenta (`loadStripe(publishableKey, { stripeAccount })`,
    memoizada), muestra “Verificando con tu banco…” y reenvía la petición con
    `intentosCompletados`.
  - La segunda vuelta no vuelve a cobrar:
    `recuperarCobrosAutenticados` verifica que cada PaymentIntent es de esta
    propuesta, de un grupo esperado, con `status = 'succeeded'` y el importe
    exacto del desglose; solo entonces `confirmar_pago_propuesta` crea la
    reserva confirmada.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 5 — Multimedia profesional, avatares y propuesta personalizada (`0023`)**

- **`0023_fase5_storage_y_perfiles_foto.sql`** (idempotente):
  - `usuarios.avatar_url text` para la foto de perfil profesional.
  - `barcos.imagenes` pasa de `jsonb` a **`text[] NOT NULL DEFAULT '{}'`**
    conservando datos (la galería estaba vacía); el **primer elemento es la
    portada principal**. Nuevo `barcos.experiencias jsonb NOT NULL DEFAULT
    '[]'::jsonb` con `{ titulo, descripcion, imagen_url }`.
  - Buckets de Storage **`barcos-media`** y **`avatares`** (`public = true`,
    límite 5 MB, `image/jpeg`, `image/png`, `image/webp`, `image/avif`) y
    políticas en `storage.objects`: **lectura pública** (`SELECT`) y
    `INSERT`/`UPDATE`/`DELETE` solo para `authenticated` en su propia carpeta
    (la primera carpeta de la ruta es `auth.uid()`).
  - Tipos regenerados con `npm run db:types` (`barcos.imagenes: string[]`,
    `barcos.experiencias: Json`, `usuarios.avatar_url: string | null`) y
    `scripts/schema-snapshot.txt` actualizado.
- **`app/actions/empresa.ts → actualizarAvatarPerfil`** (Zod): guarda
  `usuarios.avatar_url` y el nombre (`first_name`/`last_name`) del usuario
  autenticado con el cliente de servidor (el RLS de `usuarios` ya permite editar
  la fila propia) y revalida el layout. `ContextoSesion` incorpora `avatarUrl`,
  así que `DashboardShell` pinta la **foto real** en la cabecera.
- **`/dashboard/config` → `PerfilFoto.tsx`**: tarjeta superior «Mi Perfil y Foto»
  con estética *Superyacht Charter* (previsualización circular con borde champán
  y botón de cámara, subida al bucket `avatares`, barra de progreso y estado,
  edición de nombre/apellidos y borrado de la foto).
- **`/dashboard/trabajadores`**: cada persona del equipo se muestra con su avatar
  circular (inicial de respaldo).
- **`/dashboard/boats` → `GestorMultimedia.tsx`** (armador): zona **drag & drop**
  con borde discontinuo turquesa/champán, subida **múltiple** a `barcos-media`
  con previsualización inmediata y contador de progreso, etiqueta «Portada
  principal» en la primera foto, reordenación (`←`/`→`), «marcar como portada»,
  borrado y sección de **experiencias a bordo** (`titulo`, `descripcion` y foto
  opcional). Persistencia con `app/actions/registros.ts →
  guardarMultimediaBarco` (Zod + RLS de `barcos`); la lista de flota muestra la
  miniatura de portada y el número de fotos/experiencias.
- **Miniaturas reales** en el selector de barco de `/dashboard/proposals` y en el
  drawer de conversión de `/dashboard/leads` (tiras de portadas clicables).
- **Portal `/client/[id]`**:
  - Tarjeta editorial ***Superyacht Concierge*** en la cabecera con la foto
    circular enmarcada en champán y el mensaje «Propuesta diseñada especialmente
    para ti por nuestro asesor [Nombre]». El asesor se resuelve con service role
    (primer coordinador/comercial activo de la agencia de la propuesta; `propuestas`
    no guarda creador) y solo se envían nombre y avatar.
  - **`CarruselBarcoLujo.tsx`**: carrusel automático de `barcos.imagenes` con
    *crossfade* + micro-zoom cada **4,5 s**, pausa al pasar el ratón o tocar,
    controles discretos `‹` `›`, indicadores y tira de miniaturas clicables,
    respetando `prefers-reduced-motion`; debajo, las tarjetas de
    `barcos.experiencias`. Nunca expone tarifas del armador ni comisiones
    (v3 §3.3).
- **`/checkin/[token]`**: la cabecera del pase de embarque usa la **foto principal
  del barco** como fondo con degradado sobre el color de marca.
- **`TutorialModal`**: nuevos pasos «Tu foto de perfil» (Configuración) para
  admin, agencia y armador, y descripción de Flota actualizada a galería
  multimedia y experiencias.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 5 — Corrección del tour interactivo y acceso visible (`DashboardShell`)**

- **`DashboardShell`**: botón **«Guía interactiva»** (brújula + texto, pastilla
  con borde champán) en la cabecera superior, junto a notificaciones y perfil,
  con `data-tour="ayuda-cabecera"`. Incrementa el contador `solicitudApertura`
  que se pasa a `TutorialModal`, de modo que el tour se abre **siempre**,
  independientemente de `localStorage` y desde cualquier pantalla. El botón
  flotante de ayuda se conserva con `z-[9990]`.
- **`TutorialModal`**:
  - El overlay y el *spotlight* pasan a **`z-[9999]`**, por encima de cualquier
    barra o modal de la app.
  - `medir()` comprueba existencia, tamaño (`0x0`), `visibility`/`display` y
    posición en ventana. Si el elemento `data-tour` del paso no es enfocable
    (móvil con el menú cerrado, ruta distinta…), se muestra la **tarjeta del paso
    centrada** con su explicación y los botones *Anterior / Siguiente /
    Finalizar*, y el fondo deja de capturar clics para poder abrir el menú ☰.
  - Medición con reintentos (120/340/700/1200 ms) y **refresco periódico** cada
    700 ms con comparación de métricas: el paso pasa de «centrado» a enfoque sin
    cerrarse cuando el objetivo aparece.
  - El botón **Siguiente** avanza siempre al paso siguiente (sin `disabled`,
    acotado con `Math.min`); el último paso se cierra con **Finalizar**.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 5 — Tour en modo estricto y guiado (`TutorialModal`)**

- **Bloqueo total fuera del objetivo**: los cuatro paneles oscuros del
  *spotlight* y el fondo del modo centrado llevan `pointer-events-auto`, así que
  interceptan todos los clics y **solo** se puede interactuar con el elemento
  iluminado. En móvil con el menú plegado el hueco pasa al botón
  `data-tour="menu-movil"` (☰), resaltado con borde discontinuo y la etiqueta
  «Pulsa ☰ para abrir el menú»; en cuanto el sidebar se abre, el tour re-encuadra
  el paso real.
- **Avance al pulsar el objetivo**: un listener en fase de captura detecta el
  clic real sobre el `data-tour` del paso activo y avanza al siguiente (o
  finaliza en el último), con *cooldown* de 400 ms y **sin cancelar el clic**, de
  modo que el elemento conserva su acción (navegar, desplegar el menú…).
  *Siguiente* y *Anterior* siguen disponibles en la tarjeta.
- **Salida única «Saltar tutorial»**: botón explícito en la esquina superior
  derecha de la tarjeta (sustituye a la X y al «Saltar guía» del pie), que guarda
  `ima_tutorial_seen:<rol>`; se elimina el cierre con `Escape`. El botón flotante
  y el de la cabecera siguen reabriendo la guía cuando está cerrada.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Elevación visual y coreografía de animaciones**

- **`app/dashboard/components/MotionPrimitives.tsx`** (`"use client"`, todo
  respeta `useReducedMotion()`):
  - `PageTransition`: entrada `y: 10 → 0` + `opacity: 0 → 1` con
    `cubic-bezier(.22, 1, .36, 1)`.
  - `StaggerGrid` / `StaggerItem`: aparición escalonada (55 ms) para KPI, flota,
    propuestas y reservas, con variantes `div`/`ul`/`section`/`li`/`article`.
  - `AnimatedNumber`: contador con muelle (`useSpring`) y formato `es-ES`
    (`entero`, `decimal`, `euros`), sin parpadeo en el primer render.
  - `LuxuryModalWrapper`: modal/drawer con física de resorte (`stiffness 260`,
    `damping 26`) y fondo `backdrop-blur-md`; variante `alinear="derecha"` para
    paneles laterales.
- **`app/dashboard/template.tsx`**: envuelve `{children}` en `PageTransition`, de
  modo que **cada cambio de sección** del dashboard tiene transición
  cinematográfica. Se retira la animación duplicada del shell.
- **`DashboardShell`**: píldora activa deslizante con
  `layoutId="sidebar-active-pill"` (más el filete `sidebar-active-edge`),
  cabecera `glass-lux` con **breadcrumb dinámico** (Inicio / Sección) y píldora
  con el tipo de empresa.
- **`app/globals.css` — capa de lujo**: `.glass-lux` (cristal esmerilado),
  `.lux-elevated` (sombra multicapa), `.btn-lux` / `.btn-lux-ghost` (degradado
  marino→turquesa, `active:scale(.985)`, transiciones de 200 ms), `.badge-lux`
  con punto luminoso y variantes success/warning/danger/info, `.data-table`
  (cabecera arena y hover turquesa) y refinamientos del puente `.lux-legacy`
  (h1 en tipografía serif, botones azules → degradado, tarjetas con sombra,
  `thead` claro y modales con desenfoque). Todo se desactiva con
  `prefers-reduced-motion`.
- **Pantallas internas unificadas** al sistema luminoso (`boats`, `proposals`,
  `reservations`, `leads`, `clients`, `operacion`, `capitan`, `comisiones`,
  `config`, `trabajadores`, `rates`, `calendar` y el resto del dashboard):
  encabezados con `lux-eyebrow` + tipografía editorial serif, contenedores
  `surface` / `lux-elevated`, botones primarios/secundarios del sistema, badges
  con punto luminoso y tablas blancas. La normalización de superficies oscuras
  (`bg-white/5`, `bg-slate-800`, `border-slate-700`…) se aplicó a **16 ficheros**
  sin tocar lógica, handlers ni consultas.
- **Primitivas en uso real**: los KPI del inicio usan `StaggerGrid` +
  `AnimatedNumber`, y `ConfirmDialog` se reescribió sobre `LuxuryModalWrapper`.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Animaciones perceptibles, hero náutico y login editorial**

- **`MotionPrimitives` con más expresividad** (se notan al navegar y al abrir):
  - `PageTransition`: entrada desde `y: 22`, `scale: 0.985` y `opacity: 0` en
    **0.42 s** con `cubic-bezier(.22, 1, .36, 1)`; usa `key={usePathname()}`, así
    se re-anima en **cada** cambio de ruta aunque el template no se remonte. Solo
    se desactiva si `prefers-reduced-motion: reduce` es explícito.
  - `StaggerGrid` / `StaggerItem`: `staggerChildren: 0.08` con entrada desde
    `y: 20` y `scale: 0.96` y resorte (`stiffness 240`, `damping 22`).
  - `LuxuryModalWrapper`: escala desde **0.92**, resorte `300/24` y fondo
    `bg-lux-navy/60 backdrop-blur-md` (desenfoque notable).
- **`globals.css`**: `.card-luxury-hover` eleva la tarjeta **4 px** con transición
  de 320 ms, sombra `0 20px 40px -15px rgba(7,26,47,.14)` + profundidad extra y
  borde iluminado en **champán** `rgba(197,155,39,.55)` con anillo turquesa.
  Nueva clase **`.hero-nautico`** (degradado abisal `#071A2F` + orbes
  turquesa/champán y brillo lento, desactivado con movimiento reducido).
- **Hero banner náutico del inicio** (`app/dashboard/components/HeroNautico.tsx`
  renderizado desde `app/dashboard/page.tsx`): fondo `#071A2F` con **malla
  luminosa turquesa**, orbes y **filete dorado `#C59B27`**, tipografía serif
  grande en blanco, insignias de empresa activa/tipo/puesto en oro y cristal y
  **accesos rápidos iluminados por rol** (flota, tarifas, operación, propuestas,
  leads, clientes, reservas, extras, administración) con CTA en champán.
  `ResumenDashboard` acepta `hero={false}` para no duplicar la cabecera.
- **`/login` editorial de lujo**: diseño dividido; a la izquierda panel marino
  profundo (`hero-nautico`) con la marca «Superyacht Charter Ibiza», titular
  serif «El charter de lujo, orquestado», tres beneficios con iconos y filete
  dorado; a la derecha la tarjeta blanca de acceso con entrada animada
  (`y: 26`, `scale: .985`) y el formulario intacto.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Hero editorial y animaciones en cascada en todas las pantallas**

- **`app/dashboard/components/PageHeaderNautico.tsx`**: cabecera reutilizable con
  la estética de `.hero-nautico` (marino abisal `#071A2F`, malla luminosa
  turquesa, orbes y filete de oro `#C59B27`), `eyebrow` en oro con icono, título
  grande en tipografía serif blanca, subtítulo claro, `pills`
  (oro/turquesa/cristal) y slot **`acciones`** para los botones principales.
- **Aplicado en las 16 pantallas internas**: `boats`, `rates`, `calendar`,
  `proposals`, `clients`, `leads`, `reservations`, `operacion`, `capitan`,
  `trabajadores`, `comisiones`, `acuerdos`, `extras`, `productos`, `config` y
  `admin` (`PanelAdmin`). Cada página pierde su encabezado plano y gana el hero
  con sus acciones reales (Añadir Barco, Nueva Propuesta, Añadir Cliente/Lead,
  Publicar extra, navegación de fechas, toggle lista/calendario…).
- **Cascada real**: `StaggerGrid` + `StaggerItem` con `card-luxury-hover` en los
  resúmenes de Comisiones, las dos tarjetas de Configuración y las temporadas de
  Tarifas; los resúmenes y listados del resto de pantallas (operación,
  trabajadores, capitán, productos, extras, acuerdos) reciben
  `card-luxury-hover` para elevarse al pasar el cursor.
- **Tablas**: hover turquesa suave (`rgba(14,165,233,.055)`) y cabecera
  estilizada para cualquier tabla dentro de `.surface`/`.card-luxury`; los badges
  de estado de Comisiones pasan a `.badge-lux` con punto luminoso.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Tablas responsive: sin scroll horizontal y tarjetas en móvil**

- **Escritorio (1024–1440 px)**: se quitaron los `whitespace-nowrap` de las tablas
  principales (`boats`, `proposals`, `reservations`, `leads`, `clients`, `rates`,
  `payments`, resumen) y los `min-w-[560/640/720px]` de `PanelAdmin`; el padding
  de celdas se compacta a `px-3 py-3` y las tablas fuerzan `width: 100%`,
  `table-layout: auto`, `overflow-wrap: anywhere` y `word-break: break-word`. Los
  importes conservan `white-space: nowrap` para no partir cifras. Ya no hay
  scroll lateral en PC.
- **Información agrupada**: en Flota la celda del barco muestra portada, nombre y
  una sub-línea `capacidad pax · precio`; en Clientes el nombre lleva debajo el
  teléfono. Los estados de Flota, Propuestas y Reservas usan `.badge-lux`.
- **Móvil (< 768 px)**: nueva capa en `globals.css` que convierte `.data-table` y
  cualquier tabla dentro de `.surface` / `.lux-elevated` en **tarjetas apiladas**:
  `table`, `tbody` y `tr` en `display: block`, `thead` oculto, cada `tr` es una
  tarjeta blanca con borde sutil, radio y sombra suave + `mb-3`; cada `td` es una
  fila flexible (`justify-between`) con su etiqueta vía `data-label` (`::before`)
  donde existe y alineación limpia donde no. Las filas de estado vacío
  (`colspan`) se centran. Cero scroll horizontal en celulares.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Corrección del corte de palabras en celdas y badges**

- Las celdas de tabla (`.surface`, `.card-luxury`, `.lux-elevated`, `.data-table`)
  **dejan de usar** `overflow-wrap: anywhere` / `word-break: break-word` y pasan a
  `overflow-wrap: normal` + `word-break: normal`: el texto se envuelve por
  palabras completas (fin de «Instagra-m», «WhatsAp-p», «CONTACTAD-O»). Cada
  columna se limita a `max-width: 22rem` para repartir el ancho en escritorio.
- Emails, URLs y referencias largas usan la nueva utilidad **`.cell-truncate`**
  (190 px, `text-overflow: ellipsis` y `title` con el valor completo) en Clientes,
  Leads y Panel Admin (miembros y eventos).
- `.badge-lux` y `.lux-pill` incorporan `white-space: nowrap`: las insignias de
  estado y las píldoras de origen («INSTAGRAM», «WHATSAPP», «CONTACTADO») nunca se
  parten en dos líneas. En Leads el origen pasa a píldora con `whitespace-nowrap`
  y el estado a `.badge-lux`.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 6 — Contraste del hero, limpieza del tour y animaciones de alto nivel**

- **Contraste en `.hero-nautico`**: el hero y todos sus descendientes quedan
  **excluidos** del remapeo a tinta oscura de `.lux-legacy`: `h1`–`h6` y
  `.text-white` siempre `#ffffff`, subtítulos `#cbd5e1`, acentos dorados
  `#fde68a` y turquesa `#7dd3fc`, cristales `bg-white/5|10|15` a
  `rgba(255,255,255,.10)` y la píldora **`.hero-eyebrow`** (fondo
  `rgba(255,255,255,.10)`, borde `rgba(253,230,138,.35)`, texto `#fde68a`).
  Se acabaron el título negro sobre azul y la píldora ilegible.
- **Tour interactivo**: se elimina el botón flotante «?» que se solapaba con
  «Cerrar sesión»; la guía se abre desde **«Guía interactiva»** en la cabecera y
  se abandona con «Saltar tutorial».
- **Hero animado**: `HeroNautico` y `PageHeaderNautico` pasan a `motion.section`
  (entrada `y: 16 → 0`, `opacity: 0 → 1`, 0.45 s con curva editorial) y el fondo
  marino incorpora la **aurora mediterránea** (`@keyframes aurora-drift`, 18 s)
  con haz de luz turquesa/champán.
- **Nuevas primitivas** en `MotionPrimitives`: `InteractiveCard`
  (`whileHover {y:-5, scale:1.008}`, `whileTap {scale:.99}`, spring 320/26) y
  `AnimatedTableBody` + `AnimatedRow` (cascada `staggerChildren: .04`), ya en uso
  en los resúmenes de Comisiones y en la tabla de Clientes.
- **Micro-interacciones**: destello diagonal *shine* en `.btn-lux:hover::after` y
  transiciones elásticas en inputs, `.lux-pill` y `.badge-lux`. Todo se desactiva
  con `prefers-reduced-motion`.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**App (Next.js)** — ✅ sincronizada con el esquema v3

- `utils/client.ts` y `utils/server.ts` tipados con `Database`
  (`createBrowserClient<Database>` / `createServerClient<Database>`); las rutas de
  `app/api/*` también (`createClient<Database>`).
- Todas las consultas de `app/` usan ya los nombres en español: `barcos`,
  `clientes`, `tarifas`, `temporadas`, `disponibilidad`, `propuestas`, `reservas`,
  `conversaciones`, `mensajes`, `pasajeros`, `contratos`, `pagos`, `tareas`,
  `incidencias`, `propinas`, `publicaciones_marketing`, `notificaciones`,
  incluidas las suscripciones realtime (`mensajes`, `notificaciones`).
- `reservation_extras` (tabla eliminada en 0003) → `lineas_reserva` con
  `tipo = 'extra'`, `referencia_id` y `importe`.
- Columnas alineadas con el esquema real: `barcos.nombre/capacidad/precio_base/activo`,
  `disponibilidad.barco_id/fecha/clave_franja/estado`, `propuestas.cliente_id`,
  `reservas.cliente_id`, `tarifas.barco_id/temporada_id/duracion_horas`, etc.
  Tras la migración `0004` no queda ninguna referencia a columnas en inglés de
  las listadas en §6.6.
- Los estados que se escriben ya son valores válidos de los enums de PostgreSQL
  (`aceptada`, `pendiente_pago`, `borrador`, `abierta`, `resuelta`, `tbc`, `reservado`).
- `tsc --noEmit` pasa **sin errores** (antes fallaba por `implicit any` en
  `app/dashboard/*`).
**Fase 7 — Bloque 1 de mejoras de negocio (`0024`)**

- **`0024_fase7_media_agencia_pdf_y_whatsapp.sql`** (idempotente, aplicada vía MCP):
  - `barcos.ficha_pdf_url text`: ficha técnica en PDF de cada embarcación.
  - `empresas.whatsapp_comercial text` y `empresas.plantilla_bienvenida_lead text`.
  - Tabla **`public.barco_media_agencia`** (`id`, `agencia_id → empresas`,
    `barco_id → barcos`, `imagenes text[] NOT NULL DEFAULT '{}'`,
    `incluir_fotos_armador`, `mostrar_ficha_pdf`, `updated_at`,
    `UNIQUE (agencia_id, barco_id)`) con índices por `barco_id`/`agencia_id` y
    **RLS estricto**: `SELECT/INSERT/UPDATE/DELETE` solo para
    `private.es_miembro(agencia_id)` (o admin de plataforma); el armador no ve las
    fotos ni las preferencias de la agencia.
  - Bucket **`barcos-docs`** (`public = true`, 10 MB, `application/pdf`) y las
    cuatro políticas de `storage.objects` ampliadas a
    `('barcos-media', 'avatares', 'barcos-docs')`, manteniendo lectura pública y
    escritura/borrado solo en la carpeta `<auth.uid()>/…`.
- **Ficha PDF del barco (armador)**: `GestorMultimedia` gana la sección «Ficha
  Técnica (PDF)» (subir / reemplazar / quitar, límite 10 MB, borra el PDF anterior
  de su carpeta) con la nueva Server Action `guardarFichaTecnicaBarco`
  (`app/actions/registros.ts`, Zod + RLS de `barcos`); la tabla de Flota indica
  «Ficha PDF».
- **Galería propia de la agencia**: nuevo modal **«Personalizar presentación de
  flota»** (`app/dashboard/proposals/components/PresentacionFlota.tsx`), lanzado
  desde la cabecera de `/dashboard/proposals` y visible solo si la empresa activa
  es agencia. Por cada barco de sus acuerdos (los que devuelve el RLS de `barcos`)
  sube fotos propias a `barcos-media` (`<auth.uid()>/<barco>/agencia-…`), marca
  `incluir_fotos_armador`, `mostrar_ficha_pdf`, y puede restablecer la
  presentación. Server Actions en **`app/actions/media-agencia.ts`**
  (`guardarMediaAgenciaBarco` con upsert por `(agencia_id, barco_id)`,
  `eliminarMediaAgenciaBarco`).
- **WhatsApp comercial de la agencia**: tarjeta «WhatsApp Directo de la agencia»
  en `/dashboard/config` (`config/ContactoComercial.tsx`) con selector de prefijo
  internacional (`utils/telefonos.ts`), número normalizado a `+<prefijo><dígitos>`
  y plantilla de bienvenida editable con marcadores `{nombre}`, `{barco}`,
  `{fecha}` y `{agencia}` + vista previa. Server Action
  `guardarContactoAgencia` (`app/actions/empresa.ts`, Zod).
- **Portal `/client/[id]`**:
  - La galería combina las fotos de `barco_media_agencia` (primero) con las del
    armador solo si `incluir_fotos_armador`; sin fotos propias se usa la del
    armador.
  - Botón elegante **«Descargar Ficha Técnica (PDF)»** cuando existe
    `barcos.ficha_pdf_url` y `mostrar_ficha_pdf`.
  - **Se retira el chat interno** y entra la tarjeta **WhatsApp Directo** más un
    botón flotante `https://wa.me/<numero>?text=…` con el mensaje pre-rellenado
    (nombre del cliente, barco, fecha, franja y referencia de la propuesta). El
    número sale de `empresas.whatsapp_comercial` con respaldo en
    `cliente_contacto_telefono`; el logotipo se pinta en SVG (lucide no incluye
    iconos de marca).
- Tipos regenerados (`npm run db:types`: 39 tablas, 63 relaciones) y snapshot
  actualizado; `npx tsc --noEmit` y `npm run build` con `EXIT=0`. Verificado vía
  MCP el upsert de `barco_media_agencia` (fila de prueba borrada) y las políticas
  de `storage.objects`/bucket `barcos-docs`.
**Fase 7 — Bloque 2: enganche editable, comisiones mensuales y contratiempos (`0025`)**

- **`0025_fase7_enganche_comisiones_mensuales_contratiempos.sql`** (idempotente,
  aplicada vía MCP):
  - `incidencias.cliente_id uuid REFERENCES clientes(id) ON DELETE SET NULL` +
    índice `incidencias_cliente_idx`, y `incidencias.resolucion text NOT NULL
    DEFAULT 'pendiente'` con check (`reprogramada`, `reembolso_fuerza_mayor`,
    `sin_reembolso_noshow`, `penalizacion`, `pendiente`).
  - Check de `incidencias.tipo` ampliado a `meteorologia`, **`no_show`**,
    `averia`, `retraso_cliente` y `otro`.
  - Trigger `incidencias_cliente_reserva_bi` →
    `private.incidencias_cliente_desde_reserva()`: toda incidencia con
    `reservation_id` hereda `reservas.cliente_id` (verificado con un INSERT de
    prueba + ROLLBACK) y backfill de las históricas.
  - `comisiones.declarada_por_agencia boolean NOT NULL DEFAULT false`: la agencia
    puede declarar el cobro cuando el armador le pagó lo debido.
  - **`public.comisiones_ledger()`** (`SECURITY DEFINER`, `search_path = ''`,
    `EXECUTE` solo `authenticated`): libro de comisiones con nombres resueltos
    (armador, agencia, barco, fecha, franja y cliente) filtrado por
    `private.reserva_visible_empresa`. El nombre del cliente **solo** se devuelve
    a la agencia dueña, así el armador no ve la cartera de la agencia.
- **Enganche editable por el armador** (`/dashboard/config`):
  - Tarjeta **«Condiciones de Reserva y Enganche»** (`config/ConfigArmador.tsx`,
    visible solo si la empresa activa es armador) que lee `config_armador`
    (`pct_deposito`, `minutos_tbc`), ofrece presets 30 % / 50 % / 100 %, un ejemplo
    calculado y el aviso de que **el 100 % del enganche se cobra en el Stripe del
    armador** (`application_fee` solo para la tasa de la plataforma).
  - Server Action **`guardarConfigArmador`** (`app/actions/empresa.ts`, Zod 1–100 %
    y 5–1440 min, upsert por `empresa_id`). Ningún valor queda fijo en el código:
    `private.lineas_propuesta` y `public.reservar_tbc` leen la fila.
- **Comisiones mensuales por armador** (`/dashboard/comisiones` rediseñada):
  - Cada armador es un **bloque independiente** («Cuenta con {armador}») y dentro
    de él las comisiones se agrupan por **mes `YYYY-MM`** con total, estado mensual
    (`pendiente` / `pagada_armador` / `pagada` / `anulada`) e historial línea por
    línea (fecha de charter, barco, cliente, base comisionable, % aplicado,
    importe, fecha de pago, referencia y si la declaró la agencia).
  - Se filtran siempre por la **empresa activa**: nunca se mezclan cuentas de
    armadores distintos, ni siquiera con varias membresías.
  - **Armador**: liquida el mes completo o una línea concreta (fecha + referencia)
    con `marcarComisionesPagadasArmador`.
  - **Agencia**: `declararCobroArmadorAgencia` (deja constancia de cuándo le pagó
    el armador, `declarada_por_agencia = true`) y `confirmarComisionesRecibidas`
    (`pagada_armador` → `pagada`). Las tres acciones validan con Zod, comprueban
    que **todo el lote** pertenece al mismo armador/agencia y revalidan la ruta.
- **Anti-contratiempos ligado a reserva y cliente**:
  - `utils/incidencias.ts`: tipos con etiqueta de negocio (`Meteorología / No
    zarpó`, `Cliente no asistió (No-Show)`, `Avería`, `Retraso grave`) y
    `RESOLUCIONES_INCIDENCIA` con su descripción.
  - `ReportarIncidenciaModal.tsx`: formulario «Declarar contratiempo» con tipo +
    resolución (auto-sugiere No-Show → sin reembolso, fuerza mayor → reembolso,
    etc.); `abrirIncidencia` (Zod) guarda `resolucion` y el trigger rellena el
    cliente.
  - `/dashboard/clients`: insignia **«Cliente recurrente (X reservas)»** desde 2
    reservas, chip de **contratiempos** y modal de **historial** con las reservas
    (barco, fecha, franja, importe, estado) y los contratiempos (tipo, resolución,
    fuerza mayor, descripción, reserva asociada).
- **«Repetir última reserva» en `/dashboard/proposals`**: al elegir un cliente con
  reservas previas se muestra su última reserva (fecha, base y margen) y el botón
  precarga barco, franja, precio base y margen (`precioForzado` evita que el
  cálculo por tarifas lo sobrescriba); el modal incorpora el **margen de agencia**
  y el total al cliente, que se envía en `crearPropuesta` (`margenAgencia`).
- Tipos regenerados (`npm run db:types`: 39 tablas, 9 enums, 64 relaciones, 15
  funciones) y snapshot actualizado; `npx tsc --noEmit` y `npm run build` con
  `EXIT=0`.





**Fase 7 — Bloque 3: proveniencia, referidos y automatización Meta (`0026`)**

- **`0026_fase7_referidos_proveniencia_y_meta_api.sql`** (idempotente):
  - `leads` y `clientes`: `proveniencia text`, `proveniencia_detalle text` y
    `referido_por text`, con índices por canal y por referidor.
  - **Backfill** de los leads históricos desde `leads.source` (`Instagram`,
    `WhatsApp`, `Web`/`formulario_web` → `Web / Buscador`, `referido`/
    `recomendación`, `hotel`/`concierge`, `agencia`) sin sobrescribir nunca un
    valor ya informado.
  - `empresas`: `meta_phone_number_id`, `meta_whatsapp_token` (solo servidor) y
    `meta_template_bienvenida`, opcionales y con respaldo en las variables de
    entorno `META_PHONE_NUMBER_ID` / `META_WHATSAPP_TOKEN`.
  - Tipos regenerados con `npm run db:types` y snapshot actualizado.
- **`utils/proveniencia.ts`** (puro): catálogo de canales (`Instagram`,
  `WhatsApp`, `Web / Buscador`, `Recomendación / Referido`, `Hotel / Concierge`,
  `Agencia colaboradora`, `Otro`), `normalizarProveniencia` (traduce también los
  `leads.source` heredados), `etiquetaProveniencia`, `requiereDetalleProveniencia`
  y `provenienciaLegible` (canal + detalle de «Otro»).
- **`utils/meta-whatsapp.ts`** (`server-only`): `resolverCredencialesMeta` (agencia
  → entorno, con origen `agencia`/`entorno`/`sin_configurar`),
  `whatsappConfigurado` y `enviarWhatsAppCloudApi` contra
  `https://graph.facebook.com/v21.0/<phoneNumberId>/messages` con texto libre o
  **plantilla aprobada** (`meta_template_bienvenida`), timeout de 10 s y
  degradación elegante: sin credenciales o con error de Meta devuelve
  `{ enviado: false, motivo }` y **nunca** lanza.
- **`utils/emails.ts`**: `enviarBienvenidaLead` (Resend, `idempotencyKey`
  `bienvenida-lead/<leadId>`) con la plantilla de la agencia
  (`empresas.plantilla_bienvenida_lead`) o una elegante por defecto, resumen de la
  solicitud (fecha, franja, invitados, canal y referido), botón de WhatsApp y el
  branding/contacto de siempre. `renderizarPlantillaBienvenida` y
  `PLANTILLA_BIENVENIDA_POR_DEFECTO` viven en `utils/leads.ts` y los comparten
  email, WhatsApp y la vista previa de Configuración.
- **Automatización instantánea** en `app/inquire/[agenciaId]/actions.ts`: tras
  crear el lead y la notificación interna se disparan **en paralelo** con
  `Promise.allSettled` el email de agradecimiento y el WhatsApp de bienvenida, y
  cada resultado se audita en `automatizaciones_log` con `tipo_evento`
  `bienvenida_lead_email` y `bienvenida_lead_whatsapp` (`entidad_tipo = 'lead'`,
  `estado` `ejecutado`/`error`, detalle con proveedor, plantilla, `email_id`/`wamid`
  y motivo). Un proveedor caído **nunca** bloquea el alta del lead.
- **Formulario público `/inquire/[agenciaId]`**: selector **«¿Cómo nos conociste?»**
  obligatorio, campo **«Cuéntanos cómo nos conociste»** que aparece y se exige
  cuando el canal es `Otro`, y campo **«Referido por»** (amigo, concierge o agencia
  colaboradora). El resumen de la notificación interna incluye canal y referido.
- **CRM `/dashboard/leads` y `/dashboard/clients`**: alta con proveniencia,
  detalle y referido, chips de canal (`Otro · motivo`) y `Ref. <nombre>` en la
  tabla, y edición posterior con Server Actions Zod (`actualizarLeadCRM` /
  `actualizarClienteCRM` en `app/actions/registros.ts`, que resincronizan
  `leads.source` y revalidan `/dashboard/reports`).
- **Herencia en `convertirLeadAPropuesta`** (`app/actions/leads.ts`): el cliente
  creado recibe `proveniencia`, `proveniencia_detalle` y `referido_por` del lead;
  si el cliente ya existía se completan solo los campos vacíos, sin sobrescribir
  lo que la agencia haya corregido a mano.
- **`/dashboard/config` (`ContactoComercial.tsx`)**: tarjeta **Meta WhatsApp Cloud
  API** con `Phone Number ID`, plantilla aprobada y token de tipo *password*;
  `obtenerContactoAgencia` (nueva Server Action) devuelve la configuración **sin
  el token** (`tieneMetaToken`) e indica qué credenciales se usarán, y
  `guardarContactoAgencia` solo sobrescribe el token cuando se escribe uno nuevo
  (con opción de borrarlo).
- **`/dashboard/reports`**: rediseño *Superyacht Charter* con `PageHeaderNautico`,
  KPI en `.card-luxury-hover` y dos analíticas nuevas:
  **proveniencia de clientes y leads** (barras horizontales animadas con volumen,
  clientes, leads, leads convertidos a reserva, reservas, ingresos y tasa de
  conversión por canal, más el desglose de los motivos de `Otro`) y **ranking de
  referidos** (`referido_por` con clientes, leads, reservas e ingresos). Se
  mantiene el ranking de flota por ingresos, ahora en tema luminoso.
- **Tour interactivo (`TutorialModal.tsx`)**: la guía de agencia suma los pasos de
  proveniencia/referidos, galería y ficha PDF por barco, analíticas y
  WhatsApp/Meta; la de armador incorpora galería + ficha PDF, **comisiones
  mensuales separadas** y **enganche/TBC** en Configuración.
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.


**Fase 8 — Hardening de ciberseguridad (auditoría integral, sin migración)**

- **`utils/crypto.ts`** (nuevo, `server-only`): cifrado autenticado
  **AES-256-GCM** con IV aleatorio de 12 bytes y `authTag` de 16, clave de 32
  bytes derivada con SHA-256 de `APP_ENCRYPTION_KEY` (o, en su defecto,
  `SUPABASE_SERVICE_ROLE_KEY`). Formato `enc:v1:<iv>:<tag>:<dato>` en base64;
  `descifrarSecreto` devuelve el valor tal cual si **no** lleva el prefijo, así
  los **tokens legacy en claro siguen funcionando** y se recifran al guardarlos
  de nuevo. `descifrarSecretoSeguro` degrada a `null` sin lanzar.
- **`app/actions/empresa.ts`**: `guardarContactoAgencia` cifra
  `empresas.meta_whatsapp_token` antes del `UPDATE` (si el servidor no tiene
  clave, devuelve error en vez de guardar el secreto en claro) y
  `obtenerContactoAgencia` sigue sin exponerlo (solo `tieneMetaToken`).
- **`utils/meta-whatsapp.ts`**: descifra el token **en memoria** al enviar;
  `CredencialesMeta.tokenIlegible` distingue «token corrupto/clave rotada»
  (mensaje accionable en Configuración) de «API sin configurar», sin caer en
  silencio al token global.
- **`next.config.ts`**: `Strict-Transport-Security: max-age=63072000;
  includeSubDomains; preload` y **Content-Security-Policy** compatible con
  Next.js (scripts inline del bootstrap), Supabase (`https://*.supabase.co` y
  `wss://*.supabase.co`), Stripe (`js.stripe.com`, `api.stripe.com`,
  `hooks.stripe.com`, `*.stripe.com`) e imágenes de Storage/QR/`data:`/`blob:`;
  `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
  `frame-ancestors 'none'` y `upgrade-insecure-requests` en producción.
  `'unsafe-eval'` solo en desarrollo (Turbopack/HMR).
- **`utils/archivos-seguros.ts`** (nuevo, puro): detección por **Magic Bytes**
  (JPEG `FF D8 FF`, PNG `89 50 4E 47…`, WEBP `RIFF…WEBP`, AVIF `ftypavif/avis`,
  PDF `%PDF-`), comprobación de **coherencia con el MIME declarado** (archivos
  disfrazados fuera) y validación de tamaño. Aplicado antes de cada `upload()`
  en **`GestorMultimedia.tsx`** (fotos, fotos de experiencias y ficha PDF),
  **`PerfilFoto.tsx`** (avatar) y **`PresentacionFlota.tsx`** (fotos de la
  agencia). La ruta y el `contentType` que llegan a Storage salen del formato
  **real detectado**, no del nombre ni del `File.type`.
- **Permisos finos por puesto** (`utils/sesion.ts`): `PUESTOS_DIRECTIVOS`,
  `puestoPuedeMutarFinanzas` y `contextoPuedeMutarFinanzas` (admin de plataforma
  o puesto directivo; **bloquean explícitamente comercial, capitán,
  marinero/azafata, mantenimiento/limpieza y personal de servicio**). Se aplica
  en `comisiones.ts` (las 5 liquidaciones), `cancelaciones.ts` (previsualizar y
  reembolsar), `empresa.ts` (`guardarConfigArmador`/enganche, `guardarContactoAgencia`,
  `guardarPoliticaCancelacion`, `actualizarAcuerdo` y alta de colaboradores) y
  en `admin.ts` (`exigirAdmin` añade la segunda barrera de puesto).
- **Endpoints públicos**: `utils/validacion.ts` centraliza el esquema Zod UUID.
  `/client/[id]`, `/inquire/[agenciaId]` y `/checkin/[token]` validan el
  parámetro con Zod antes de consultar (404 si no encaja), registran el error de
  Postgres **solo en el servidor** (`console.error`) y muestran un aviso neutro
  (`ERROR_CONSULTA_PUBLICA`); ya no se propaga ninguna excepción cruda al
  visitante.
- **Contraseñas** (`utils/passwords.ts`, nuevo): mínimo **10 caracteres**, máximo
  72, mayúscula, minúscula, número y **lista negra de contraseñas filtradas**
  habituales. Se aplica en `/register` (checklist en vivo + botón bloqueado),
  `utils/altas.ts` (barrera final antes de Supabase Auth), `app/actions/admin.ts`
  y el alta de colaboradores de `empresa.ts`.
- **Fin de los errores crudos en el pago**: `crearSetupIntentPago`
  (`app/client/[id]/actions.ts`) y `/api/stripe/cobrar` ya no devuelven el
  `error.message` de Stripe ni de Postgres al navegador: se registran con
  `console.error` y el cliente recibe un mensaje neutro (el detalle interno sigue
  quedando en `pagos.motivo` para auditoría).
- Verificación: `npx tsc --noEmit` y `npm run build` con `EXIT=0`.

**Fase 9 (ampliación) — Subida directa, diseño en propuesta y vista previa en vivo**

- **Sin migración nueva**: los campos nuevos viven dentro del jsonb existente
  `empresas.captacion_visual` (`0027`): `aplicar_en_propuesta` (bool, por
  defecto `true`; `parsearCaptacionVisual` solo desactiva con `false`
  explícito, así el jsonb legado sin la clave se comporta como activado),
  `mensaje_cabecera_propuesta` (≤280) e `imagen_cabecera_propuesta_url`
  (nullable). Constante `MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO` =
  «Tu propuesta de charter exclusivo».
- `utils/captacion-visual.ts`: nuevos `DisenoPropuesta`,
  `resolverDisenoPropuesta(jsonb, colorBaseAgencia)` —la imagen de la
  propuesta manda sobre la Hero; el primario solo manda con la paleta
  `personalizada`, en el resto manda `empresas.brand_color` o el azul de
  plataforma; con el toggle apagado devuelve `aplicar: false` con el diseño
  de plataforma— y `claseSuperficieTarjeta(estilo)`.
- `app/actions/captacion.ts`: schema Zod y payload ampliados con los tres
  campos; al guardar se añade
  `revalidatePath('/client/[id]', 'page')` a las revalidaciones ya existentes
  de `/dashboard/config` e `/inquire/[agencia]`.
- `app/dashboard/config/DisenoCaptacion.tsx` reescrito: **subida directa** de
  Hero, galería múltiple (máx. 8) e imagen de propuesta a
  `barcos-media/<auth.uid()>/captacion/<carpeta>-<uuid>.<ext>` validando el
  contenido real con `validarArchivoSeguro` (Magic Bytes, 5 MB) y
  `getPublicUrl`; al reemplazar/eliminar una foto del bucket también se
  borra de Storage (`rutaEnBucket` + `remove`). Bloque «Aplicar también en
  la página de propuesta y pago» con interruptor accesible (`role=switch`),
  subida opcional y textarea del mensaje editorial.
- `/client/[id]`: `types.ts` añade `PortalDiseno = DisenoPropuesta`;
  `page.tsx` selecciona `empresas.brand_color, captacion_visual` y pasa
  `diseno` resuelto al portal; `PortalCliente.tsx` aplica paleta, estilo de
  tarjeta, imagen de cabecera (fondo atenuado) y mensaje editorial con
  fallback `DISENO_PLATAFORMA` sin diseño aplicado, **sin tocar la lógica de
  pago** (`PagoUnico` intacto).
- **Vista previa en vivo** en la propia tarjeta de Configuración con
  pestañas «Formulario Captación» / «Página de Propuesta» (`role=tablist`),
  alimentada por los mismos `parsearCaptacionVisual` +
  `resolverDisenoPropuesta` que consume el portal real; mocks sin guardar y
  sin enviar datos (importe ficticio formateado con `formatearEuros`).
- Verificación: `npx tsc --noEmit` y `npx eslint app utils` con `EXIT=0` y
  `npm run build` con `BUILD_EXIT=0` / `EXIT=0`.


**Fase 10 — Video en hero, Resend por empresa, WhatsApp en captación y tema dashboard (migración `0028`)**

- `0028_fase10_video_hero_y_resend_por_empresa.sql`: `empresas.resend_api_key`
  y `empresas.resend_from_email` (text, nullable); bucket `barcos-media`
  ampliado a 25 MB (`26214400` bytes) con MIME
  `image/jpeg|png|webp|avif|video/mp4|video/webm`. Tipos regenerados vía
  `scripts/schema-snapshot.txt` + `npm run db:types`.
- `utils/archivos-seguros.ts`: soporte `mp4`/`webm` (`TIPOS_HERO`,
  `TIPOS_VIDEO`, `ES_VIDEO`); Magic Bytes MP4 (`ftyp` + marcas) y WEBM
  (`1A 45 DF A3`); hero hasta 25 MB, propuesta y galería siguen en 5 MB.
- **Resend por empresa**: `app/actions/empresa.ts` guarda la key **cifrada**
  con `cifrarSecreto` (AES-256-GCM); campos Zod `resendApiKey` (máx 400),
  `resendFromEmail` (email válido o vacío) y `eliminarResendKey`. 
  `obtenerContactoAgencia` nunca expone la clave: solo devuelve
  `resendFromEmail`, `tieneResendKey`, `resendKeyIlegible` y `origenResend`
  (`agencia|entorno|sin_configurar`). `utils/emails.ts`:
  `resolverResendEmpresa()` descifra solo en memoria, crea una instancia nueva
  por envío y cae a `RESEND_API_KEY` global si la empresa no tiene key propia;
  una key guardada pero ilegible (clave de cifrado rotada) **no** cae en
  silencio a la global: devuelve motivo. Remitente con prioridad
  `resend_from_email` > `email_from` > `onboarding@resend.dev`. Eliminadas las
  puertas prematuras `emailsConfigurados()` en confirmación, bienvenida lead,
  recordatorio 24 h y seguimiento post-charter;
  `app/api/cron/arm-emails/route.ts` degrada por envío a
  `{enviado:false,motivo}`. UI en
  `app/dashboard/config/ContactoComercial.tsx`: sección «Correo Transaccional
  (Resend)» con badge de origen, input de remitente, input password de clave,
  nota de cifrado, checkbox «Borrar clave al guardar» y alerta si la clave
  guardada es ilegible.
- **Hero imagen/vídeo**: `utils/captacion-visual.ts` añade `HeroMediaTipo`,
  `esUrlDeVideo()`, `resolverHeroMediaTipo()` (inferencia por extensión para
  registros legacy sin `hero_media_tipo`), `hero_media_tipo` (defecto
  `imagen`) y `DisenoPropuesta.cabeceraEsVideo` (imagen propia de propuesta =
  siempre imagen; hero reutilizado = vídeo si tipo explícito o URL mp4/webm).
  `app/actions/captacion.ts` persiste `hero_media_tipo: enum['imagen','video']`.
  `DisenoCaptacion.tsx` generaliza la subida (`subirUnArchivo` con opciones;
  hero acepta imagen/vídeo hasta `TAMANO_MAXIMO_HERO` 25 MB con `TIPOS_HERO`),
  pestañas Imagen/Vídeo y preview con `<video autoPlay muted loop playsInline>`
  o `<img>`; `eliminarHero` resetea a `imagen`. Render real en
  `app/inquire/[agenciaId]/page.tsx` (`resolverHeroMediaTipo`) y en
  `PortalCliente.tsx` (`DISENO_PLATAFORMA.cabeceraEsVideo:false`; fondo de
  propuesta con `<video>` cuando `cabeceraEsVideo`).
- **Previews mejoradas** en `DisenoCaptacion.tsx`: fondo de captación y de
  propuesta con vídeo según tipo; botón WhatsApp en preview de captación
  (placeholder `wa.me/34600000000`, `preventDefault`); tarjeta del asesor en
  preview de propuesta y maqueta de carrusel (aspect 16/10, degradado,
  controles `ChevronLeft/Right`, contador, puntos y miniaturas) reutilizando
  la estructura de `CarruselBarcoLujo.tsx`.
- **WhatsApp en captación (real)**: `whatsapp_comercial` se selecciona en
  `inquire/[agenciaId]/page.tsx` y se pasa como prop a
  `FormularioCaptacion.tsx`; botón «Contactar por WhatsApp directo» en el
  formulario y en la confirmación (`https://wa.me/<solo dígitos>?text=...` con
  nombre/personas/fecha interpolados; SVG `WhatsappIcono` reutilizado del
  portal, lucide no incluye marcas).
- **Tema dashboard personalizable**: `utils/tema-dashboard.ts` (paletas
  `superyacht_clasico`, `mediterraneo_esmeralda`, `oceano_profundo`,
  `borgona_lujo`, `personalizada`; estilos `editorial_cristal`,
  `solido_elevado`, `compacto_ejecutivo`; `parsearTemaDashboard`,
  `resolverTemaDashboard`, `coloresEfectivosTema`,
  `variablesCssTemaDashboard` → `--lux-sidebar/--lux-primary/--lux-accent/--lux-tema-estilo`).
  `guardarTemaDashboard` y `obtenerTemaDashboardActiva` en
  `app/actions/captacion.ts` (Zod con `COLOR_RE`, exige empresa activa y
  `contextoPuedeMutarFinanzas`, fusiona el jsonb `captacion_visual` sin pisar
  claves previas al guardar `tema_dashboard`, revalida `/dashboard/config` y
  `/dashboard`). UI `app/dashboard/config/TemaDashboardConfig.tsx` con preview
  en vivo (sidebar/KPI/botón), montada en `config/page.tsx` tras
  `DisenoCaptacion`; `app/dashboard/layout.tsx` lee `captacion_visual` de la
  empresa activa y pasa `variablesTema` a `DashboardShell.tsx` (`style` +
  `data-lux-tema` en la raíz); `globals.css` consume las vars en
  `[data-lux-tema] .sidebar-lux` (con `color-mix`) y ajustes
  `solido_elevado`/`compacto_ejecutivo` para `.btn-lux`/`.card-luxury`. Cualquier
  fallo de lectura en el layout degrada al tema de plataforma.
- Verificación: `npx tsc --noEmit` y `npx eslint app utils` con `EXIT=0`;
  `npm run build` con `EXIT=0`.

**Fase 11 — Abonos parciales de comisiones, historial unificado de movimientos y vistas Día/Semana/Mes del calendario (migración `0029`)**

- `0029_fase11_abonos_comisiones_y_historial_movimientos.sql` (aplicada en BD vía MCP):
  - `comisiones.monto_pagado numeric(10,2) NOT NULL DEFAULT 0` con backfill
    (`monto_pagado = commission_amount` donde `estado = 'pagada'` y aún a 0).
  - `comision_abonos` (RLS por `private.es_miembro` de agencia/armador o
    `private.es_admin_plataforma()`): cada pago/abono es una fila con
    `comision_id`, `empresa_emisora_id`, `rol_actor`, `monto > 0`, `referencia`
    y `notas`; índice por `(comision_id, created_at desc)`.
  - `movimientos_historial` (RLS: admin, `private.es_miembro(agencia_id/armador_id)`
    o `capitan_id = private.mi_usuario_id()`): línea de tiempo unificada con
    `reserva_id`/`propuesta_id`, `categoria` (`reserva|pago|comision|cancelacion|incidencia`),
    título, detalle, importe, `actor_nombre` e índices por participante, armador y reserva.
  - `private.fn_movimiento_historial()` (`SECURITY DEFINER`, `search_path = ''`,
    `EXECUTE` solo `authenticated`) + triggers `trg_mov_*` en `reservas`
    (creación, cancelación y cambios a `en_curso|completada|pagada`), `pagos`
    (INSERT), `comisiones` (generada, abonada, liquidada o anulada) y
    `comision_abonos` (INSERT). Notifica a agencia y armador con
    `private.arm_notificar_empresa` (título + detalle, con importes); al capitán
    solo le llega el título, sin importes, y solo para `reserva/pago/incidencia`.
  - `public.comisiones_ledger()` recreada con `DROP FUNCTION` previo (cambiar
    `RETURNS TABLE` exige soltarla: error `42P13` si no) añadiendo `monto_pagado`
    (`coalesce(c.monto_pagado, 0)`) como 7ª columna, sin tocar el resto del libro.
- **Abonos en comisiones**: Server Action `registrarAbonoComision`
  (`app/actions/comisiones.ts`, Zod + `contextoPuedeMutarFinanzas`) inserta el abono,
  suma `monto_pagado` y actualiza el estado — armador → `pagada_armador`,
  agencia → `parcial` (o conserva `pagada_armador`), liquidación completa →
  `pagada` + `confirmada_el` — rechazando `anulada`/`pagada`, saldo ≤ 0 o abono
  mayor que el pendiente, con `revalidatePath`.
- **UI comisiones** (`/dashboard/comisiones`): carga los abonos agrupados por
  comisión, botón «Registrar pago / abono» (total pendiente o importe parcial +
  referencia), barra de progreso Pagado/Recibido-Pendiente-Total y desplegable
  «Historial de abonos y movimientos» con el panel `<HistorialMovimientos>` al final.
- **Historial unificado**: componente cliente `HistorialMovimientos.tsx` (consulta
  `movimientos_historial` con la RLS del usuario, filtro opcional por `reservaId`,
  categorías con icono, importe, actor y fecha), montado en `/dashboard/comisiones`
  y como panel global (últimos 50) en `/dashboard/reservations`.
- **Calendario Día/Semana/Mes**: `ItinerarioCalendar.tsx` amplía
  `AlcanceCalendario` a `"dia" | "semana" | "mes"` (vista Agenda del Día con
  `min-h-11`, navegación por día/semana/mes y título localizado) y añade el filtro
  `FiltroEstadoCalendario` (`todas|pendientes|completadas`), compartido por
  Reservas, Operación y Vista Capitán; el capitán sigue sin `permitirImportes`
  (nunca ve precios ni comisiones, v3 §3.2).
- **Tutorial**: `TutorialModal.tsx` menciona los abonos parciales y el historial
  (admin, agencia y armador), las vistas Día/Semana/Mes con filtros (agencia,
  armador y capitán).
- Tipos regenerados con `npm run db:types` (41 tablas, 9 enums, 69 relaciones,
  15 funciones; snapshot con `monto_pagado`, ambas tablas y sus FK). Verificación:
  `npx tsc --noEmit` y `npx eslint app utils` con `EXIT=0`.

**Fase 12 — Idioma persistente por perfil ES/EN (`0030`)**

- Migración `supabase/migrations/0030_fase12_idioma_usuario_persistente.sql`:
  `ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS idioma text NOT NULL
  DEFAULT 'es' CHECK (idioma IN ('es', 'en'))` (idempotente).
- Diccionario: `utils/i18n-types.ts` define el tipo `Idioma = "es" | "en"`;
  `utils/i18n.ts` define `TRADUCCIONES_ES` (~390 claves), deriva
  `ClaveTraduccion = keyof typeof TRADUCCIONES_ES` y tipa
  `TRADUCCIONES_EN: Record<ClaveTraduccion, string>` completo (si falta una
  clave en inglés, `tsc` no pasa), más `traducir(idioma, clave)` y
  `tTexto(idioma, textoEs)` (lookup inverso ES→EN para traducir textos ya
  escritos en los componentes sin reescribir cada pantalla).
- Persistencia: `obtenerContextoSesion()` (`app/actions/sesion.ts`) lee
  `usuarios.idioma` y lo expone como `ContextoSesion.idioma` (con fallback
  `'es'` si el perfil no trae valor); `guardarIdiomaUsuario`
  (`app/actions/empresa.ts`, Zod `z.enum(['es', 'en'])` y sesión válida) hace
  `UPDATE usuarios SET idioma` solo sobre la fila del usuario autenticado y
  `revalidatePath('/dashboard', 'layout')`. Tipos regenerados con
  `npm run db:types` (`utils/database.types.ts` y `scripts/schema-snapshot.txt`
  incluyen la nueva columna).
- UI: `IdiomaProvider` (`app/dashboard/components/IdiomaProvider.tsx`) se
  monta en `DashboardShell` con `inicial = contexto.idioma` y expone
  `{ idioma, t, tTexto, cambiarIdioma, guardandoIdioma }`; al cambiar de
  idioma guarda primero en servidor y solo aplica el nuevo estado si la
  acción devuelve `ok`. Selector ES/EN en la tarjeta «Mi Perfil y Foto» de
  `/dashboard/config` (`PerfilFoto.tsx`, con `aria-pressed` y estado
  deshabilitado mientras guarda). Traducción aplicada vía `useIdioma()` en
  `DashboardShell`, `PageHeaderNautico`, `TutorialModal`,
  `HistorialMovimientos` y las páginas `boats`, `proposals`, `leads`,
  `clients`, `reservations`, `operacion`, `capitan` y `comisiones`.
- Verificación del cierre: `npx tsc --noEmit` y `npx eslint app utils`
  terminan sin errores (`OK` en `tsc.txt`, limpio antes del commit).

**Fase 13 — Verificación real de comisiones y aviso de tarifa en la propuesta
(`0031`)**

- Migración `supabase/migrations/0031_verificacion_real_comisiones.sql` (aplicada
  en BD vía MCP; snapshot y tipos regenerados con `npm run db:types`):
  - `barcos.modalidad_tarifa text NOT NULL DEFAULT 'pendiente_confirmar'` con
    `CHECK ('todo_incluido', 'solo_barco', 'pendiente_confirmar')`: modalidad de
    tarifa **visible al cliente**. Los 8 barcos piloto quedan sin clasificar (sin
    aviso) hasta que el armador la elija en Flota. Los campos `descripcion` de los
    8 barcos están vacíos, así que había que hacerla explícita.
  - `comision_abonos`: `comprobante_url`, `metodo_pago`, `estado_verificacion`
    (`pendiente_confirmacion | confirmado | rechazado`, default
    `pendiente_confirmacion`), `motivo_rechazo` y `verificado_el`. Backfill a
    `confirmado` solo para abonos con más de 1 día (la tabla tenía 0 filas: no-op).
  - RLS `UPDATE` (`comision_abonos_update`) para miembros de agencia/armador o
    admin de plataforma + `GRANT UPDATE` a `authenticated` (el `INSERT` ya
    existía desde `0029`).
  - Bucket `barcos-docs` ampliado a PDF + imagen (`jpeg`/`png`/`webp`, 10 MB)
    para los comprobantes.
  - Trigger `trg_abono_rechazado` / `private.fn_abono_rechazado_aviso()`: al pasar
    un abono a `rechazado` notifica al armador vía
    `private.arm_notificar_empresa(..., 'comision_abono_rechazado', ...)` con el
    importe y el motivo. `notificaciones` no tiene CHECK en `type`, sin cambios.
- **Aviso de tarifa en `/client/[id]`** (antes que las comisiones, por orden de
  entrega): `app/client/[id]/page.tsx` lee `barcos.modalidad_tarifa` (service
  role, portal server-side) y `PortalCliente.tsx` pinta el aviso en el resumen,
  con el texto EN entre paréntesis. `pendiente_confirmar` no muestra nada.
  - Todo incluido (verde): **«All-inclusive: Boat, Captain, Fuel & VAT included»**.
  - Solo barco (ámbar): **«Boat only — Fuel (by consumption), Captain (if
    applicable) and 21% VAT are paid separately at embarkation»**.
  - La modalidad se edita en Flota (`/dashboard/boats`): campo en
    `crearBarco` (Zod, default `pendiente_confirmar`) y en la edición directa del
    modal; claves i18n `flota.modalidad-*` en ES/EN.
- **Comisiones con verificación real** (`app/actions/comisiones.ts`):
  - El abono del **armador** nace `pendiente_confirmacion` y **no suma** a
    `comisiones.monto_pagado` (solo pasa la comisión a `pagada_armador` si estaba
    `pendiente` y sin nada confirmado). El de la **agencia** (receptora) se
    confirma al instante, como antes.
  - `subirComprobanteComision(FormData)`: Magic Bytes en servidor
    (`validarArchivoSeguro`, PDF/JPEG/PNG/WebP ≤ 10 MB) y subida a `barcos-docs`
    en la carpeta propia (`<auth.uid()>/comisiones/<comisión>/…`), la misma
    partición de la RLS de Storage; devuelve la URL pública.
  - `registrarAbonoComision` acepta `metodoPago` y `comprobanteUrl` (validados
    con Zod; la URL debe vivir en la carpeta propia del bucket).
  - `confirmarAbonoComision({ abonoId })`: solo la agencia que cobra; marca
    `confirmado`, limpia `motivo_rechazo`, suma a `monto_pagado` y recalcula el
    estado (`pagada` al completar, si no `pagada_armador`), con guarda contra
    superar el total. Idempotente si ya estaba confirmado. **Es también la
    retractación**: confirmar un abono rechazado lo rehabilita (y el historial
    `movimientos_historial` sigue registrando entradas/salidas vía el trigger de
    `0029`, sin necesidad de tocar tablas).
  - `rechazarAbonoComision({ abonoId, motivo })`: solo la agencia; la confirmación
    de un abono confirmado se bloquea; el trigger de `0031` avisa al armador.
  - UI `/dashboard/comisiones`: el formulario del abono suma método de pago y
    comprobante opcional (con aviso «pendiente de verificación» para el
    armador); el historial pinta el estado (pendiente/confirmado/rechazado),
    «Ver comprobante», confirmar (retracta) y rechazar con motivo, visible para
    el armador. Claves `comisiones.*` nuevas en ES/EN (`utils/i18n.ts`).
  - El flujo de 2 pasos por meses (`marcarComisionesPagadasArmador` /
    `declararCobroArmadorAgencia` / `confirmarComisionesRecibidas`) no cambia: la
    verificación real se aplica a los abonos parciales/totales de `0029`.
- **Nota**: `private.arm_notificar_empresa` prefiere coordinacion/admin/armador y
  si no existe ninguno notifica a todos los miembros activos (con `esArmador`
  = `true` para el rechazo, así el importe llega a la contraparte). Verificado
  contra el código real de la función en BD antes de escribir el trigger.

**Fase 14 — Tutoriales detallados por sección (sin SQL)**

- **`utils/tutoriales-seccion.ts`**: guías paso a paso bilingües (ES/EN,
  resueltas con `useIdioma()`) para las 12 rutas objetivo: `/dashboard`
  (hero, accesos rápidos, KPI y próximas salidas), `/dashboard/boats` (alta,
  modalidad todo incluido/solo barco, galería drag & drop, experiencias y
  ficha PDF), `/dashboard/rates` (temporadas, franjas y puertos),
  `/dashboard/proposals` (presentación de flota, alta con TBC, repetir última
  reserva y envío del enlace), `/dashboard/leads` (enlace público,
  proveniencia/referidos y asistente IA editable), `/dashboard/clients`
  (historial, insignia de recurrente y alerta de contratiempos),
  `/dashboard/reservations` (toggle Lista/Calendario, pase QR,
  cancelaciones/reembolsos e historial unificado), `/dashboard/operacion`
  (asignación sin solapes y declaración de contratiempos),
  `/dashboard/capitan` (Día/Semana/Mes, escaneo QR, check-in con firma, cobro
  de saldo y propinas privadas), `/dashboard/comisiones` (cuentas separadas
  por armador/mes, abonos con comprobante y confirmación/rechazo con
  retractación), `/dashboard/config` (foto e idioma persistente, tema/paleta,
  WhatsApp/Meta/Resend, diseño de captación/propuesta con vídeo-imagen y %
  de enganche) y `/dashboard/admin` (empresas/usuarios, acuerdos, tasa
  fija/porcentual, logs ARM y visor de auditoría). Exporta
  `EVENTO_ABRIR_TUTORIAL_SECCION` + `solicitarTutorialSeccion()` y los
  helpers `rutaTutorialDe()` / `pasosDeSeccion()` (coincidencia exacta o por
  prefijo).
- **`app/dashboard/components/TutorialSeccionModal.tsx`**: misma mecánica
  estricta que `TutorialModal` —spotlight en `z-[9999]` con cuatro paneles
  que bloquean los clics fuera del bloque enfocado, avance con clic real
  sobre el elemento iluminado (sin cancelar su acción), refresco por
  scroll/resize/intervalo, tarjeta con Anterior / Siguiente / Finalizar y
  botón explícito «Saltar tutorial / Skip tutorial»— y fallback centrado con
  aviso cuando el bloque vive en una pestaña, vista o detalle cerrado.
  Resuelve el objetivo buscando primero `data-seccion-tour` y, como respaldo,
  `data-tour` (toggles e historial ya anclados). Al navegar a otra ruta se
  abandona la guía; no toca la clave `ima_tutorial_seen` del tour global.
- **Disparador**: botón «Tutorial de esta sección / Section guide» en
  `PageHeaderNautico` (siempre visible si la ruta tiene guía; detecta la ruta
  con `usePathname()` vía `rutaTutorialDe`) y en `HeroNautico` (solo en
  `/dashboard`), que dispara el evento DOM que escucha el modal único montado
  en `DashboardShell` junto a `TutorialModal`. Claves i18n nuevas
  `tutorial.seccion-boton`, `tutorial.seccion-abrir` y
  `tutorial.seccion-sin-objetivo` (ES/EN en `utils/i18n.ts`).
- **Anclajes `data-seccion-tour`** en los bloques principales: cabecera
  común, hero y accesos de Inicio, KPI y próximas salidas, alta/modalidad/
  tabla/fotos de Flota, temporadas y tarifas, presentación/nueva propuesta/
  tabla/repetir última/enviar al cliente, enlace/tabla/asistente IA de
  Leads, insignia/historial/alerta de Clientes, toggle/tabla/pase QR/
  cancelación de Reservas, toggle/escáner/asignación/contratiempos/check-in
  de Operación, toggle/pago/propinas de Vista Capitán, cuentas/abonos/
  verificación de Comisiones, perfil-foto-idioma/contacto/tema/Stripe/
  diseño/enganche de Configuración y pestañas/empresas/acuerdos/ARM/
  auditoría de Admin. `StaggerGrid` no propaga `data-*`, así que KPI y
  temporadas se anclan en un `<div>` envoltorio real.
- **Regla permanente de sincronización** blindada en `.clinerules` n.º 6 y en
  `CONTEXT.md` §7 (Convenciones) y §8: cualquier alta, cambio o borrado de un
  segmento, botón o flujo en `/dashboard/*` exige actualizar
  `utils/tutoriales-seccion.ts` (ES/EN) y sus anclajes antes de cerrar el
  bloque.
- Verificación (regla Windows): `cmd /c "npx.cmd tsc --noEmit > tsc.txt 2>&1
  && npx.cmd eslint app utils >> tsc.txt 2>&1 && echo OK >> tsc.txt"` →
  `OK` sin errores; temporales eliminados antes del commit.

**Fase 15 — Blindaje legal (migración `0032` + UI)**

- `0032_fase15_blindaje_legal_lssi_rgpd.sql` **aplicada en BD** (verificada
  por Supabase MCP: migración `20261211161410` y columnas presentes) y tipos
  regenerados con el snapshot actualizado (`scripts/schema-snapshot.txt`):
  `config_plataforma.razon_social/nif_cif/domicilio_fiscal/email_legal` y
  `texto_aviso_legal/texto_privacidad/texto_cookies/texto_condiciones_plataforma`;
  `leads.consentimiento_rgpd_at`; `propuestas.terminos_aceptados_at` y
  `version_terminos`. La identidad fiscal real queda pendiente de editar en
  el panel admin (la migración siembra marcadores «Pendiente…»).
- Páginas públicas `app/legal/[slug]/page.tsx` (Server Component, service
  role con fallback a los valores de `0032`): Aviso Legal (LSSI-CE art. 10),
  Privacidad (RGPD/LOPDGDD: responsable, finalidades, bases, derechos y
  conservación), Cookies (solo técnicas: sesión Supabase Auth y pago
  Stripe/3DS; sin analítica) y Condiciones (información precontractual
  TRLGDCU art. 97, PSD2/3DS, cancelación/reembolsos y excepción de
  desistimiento del art. 103.l). `utils/terminos.ts` centraliza slugs,
  versión base `2026-12-10-v1` y el hash corto de los textos configurables.
- `app/components/FooterLegal.tsx` montado en `/login`,
  `/inquire/[agenciaId]`, `/client/[id]` (portal) y `/checkin/[token]`
  (pase de embarque), además de en las propias páginas `/legal/*`.
- Editor en `/dashboard/admin`: formulario «Identidad fiscal y textos
  legales (LSSI / RGPD)» (`data-seccion-tour="legal-admin"`, estado
  inicializado desde `config.razonSocial…textoCondiciones` de la página
  server) y Server Action `actualizarDatosLegalesPlataforma` en
  `app/actions/admin.ts` (Zod, guard `exigirAdmin`, upsert de
  `config_plataforma id=1` con vacío → NULL y `revalidatePath` de las
  cuatro rutas `/legal/*`). Paso de tutorial `legal-admin` bilingüe
  ES/EN en `utils/tutoriales-seccion.ts`.
- Captación pública `/inquire/[agenciaId]`: casilla obligatoria de
  autorización RGPD con enlaces a Privacidad/Aviso Legal
  (`FormularioCaptacion`, estado `consentimiento`); en servidor
  `consentimientoRgpd: z.literal(true)` y se persiste
  `leads.consentimiento_rgpd=true` + `consentimiento_rgpd_at` (instante
  UTC). La conversión a cliente hereda el consentimiento solo si el lead
  procede del formulario web.
- Pago `/client/[id]`: casilla obligatoria en `PagoUnico` («Acepto las
  condiciones de contratación… excepción de desistimiento del art.
  103.l) TRLGDCU», botón deshabilitado sin marcar) y exigencia en
  servidor `aceptaTerminos: z.literal(true)` en `/api/stripe/cobrar`,
  que persiste `propuestas.terminos_aceptados_at` + `version_terminos`
  (calculada en servidor) **antes** de los cargos de Stripe, en la
  vuelta 3DS también, de forma idempotente (solo si aún es NULL).

**Mantenimiento — Auto-navegación de pestañas y vistas en tutoriales
detallados por sección (2026-12-11)**

- `utils/tutoriales-seccion.ts`: `PasoSeccion.prepararSelector?: string |
  string[]` (sexto parámetro opcional de `paso()`), selector CSS —o secuencia
  ordenada— del botón que abre la vista oculta del objetivo.
- `app/dashboard/components/TutorialSeccionModal.tsx`: al cambiar de paso, si
  el objetivo (`data-seccion-tour`/`data-tour`) no es enfocable y el paso
  define `prepararSelector`, pulsa el disparador una vez (nunca si el
  preparador es el propio objetivo, p. ej. `toggle-vista`), hace
  `scrollIntoView({ behavior: 'smooth', block: 'center' })` y re-mide a los
  250 ms con reintentos suaves `[0, 250, 450, 900, 1500]`; el fallback
  centrado solo aparece al agotar los reintentos, sin parpadeo durante las
  animaciones de `PageTransition`/`StaggerGrid`. El intervalo de 700 ms y el
  avance por clic real sobre el spotlight se conservan.
- Anclas `data-tour-tab`: `admin-{id}` en las pestañas de `PanelAdmin`
  (`admin-empresas`, `admin-parametros`, `admin-automatizaciones`,
  `admin-auditoria`), `vista-lista`/`vista-calendario` en
  `ToggleVistaItinerario`, `mes-comisiones` e
  `historial-abonos-comisiones` en `/dashboard/comisiones`, y
  `detalle-reserva`/`reserva-{tab}` en el detalle de
  `/dashboard/reservations`.
- Pasos conectados: Admin (`empresas-admin`, `acuerdos-admin`,
  `legal-admin`, `automatizaciones-admin`, `auditoria-admin`); Reservas
  (`tabla-reservas` → Lista, `cancelacion-reserva` → pestaña Cancelación);
  Operación (`asignacion-trabajador`, `contratiempos-operacion`,
  `checkin-operacion` → Lista); Capitán (`propinas-capitan` → Lista);
  Comisiones (`verificacion-abonos` → mes + historial de abonos). Sin
  preparador a propósito: destinos tras modal de fila (Barcos/Clientes/
  Reservas `pase-qr`), el comprobante dentro del formulario de abono, la
  confirmación de abono sin abonos previos y toda Configuración (pila
  vertical sin pestañas ni acordeones; la resuelve la re-medición).

**THE TRIBE — Bloque B: cobro 100% a Marc sin Stripe de agente, extras
gratuitos incluidos y checklist de preparación (migración `0036`)**

- **`0036_the_tribe_cobro_marc_incluidos_y_checklist.sql`** aplicada en BD
  (replay-safe: `DROP FUNCTION IF EXISTS` + `CREATE FUNCTION` en
  `private.lineas_propuesta`). Añade
  `config_plataforma.exigir_stripe_agencia boolean NOT NULL DEFAULT false`,
  pone la tasa de plataforma a 0 (`tasa_reserva`, `pct_tasa_reserva` y
  `pct_comision_extras`) y crea `extras.es_gratuito` con CHECK de precio 0,
  `barco_incluidos` y `reserva_checklist_items`.
- **`private.lineas_propuesta(uuid)`** con `search_path = ''` y todas las
  referencias calificadas `public.*` (corrige el `42P01` vivo con
  `search_path=''`). Con `exigir_stripe_agencia=false`: la `tarifa_agencia` y
  los extras prepago se cobran en la cuenta del armador y la línea
  `tasa_plataforma` se omite si el importe es 0. Verificado por SQL en
  transacción con rollback: propuesta fresca → solo línea `barco` 420 €
  (30 %) con cobrador Marc (`e24a8766-6758-4f12-89ef-647c95e5e151`) y sin
  tasa; con margen simulado de 200 €, la `tarifa_agencia` va también 100 %
  a Marc. `desglose_propuesta` hereda el ajuste y `/api/stripe/cobrar`
  agrupa por `empresa_cobradora_id`, así que solo se crea el grupo de Marc.
- **Interruptor en Admin**: `exigirStripeAgencia` conectado en schema Zod,
  upsert de `actualizarConfigPlataforma` (`app/actions/admin.ts`) y UI de
  `PanelAdmin` con ancla `exigir-stripe-agencia`. En `/dashboard/config`
  el bloque Stripe solo se oculta a la agencia pura con el interruptor
  apagado (el armador lo ve siempre) y `ContactoComercial` oculta
  Meta/Resend para `nivelAgente==='simple'`.
- **Extras gratuitos en tres capas**: BD (`extras.es_gratuito` +
  CHECK precio 0), acción/Zod en `app/actions/extras.ts` (`gratuito`
  fuerza `price=0`) y UI en `/dashboard/extras` (badge «Incluido · 0 €»,
  precio deshabilitado, ancla `extra-gratuito`).
- **`barco_incluidos`** (barco + extra gratuito, UNIQUE por pareja):
  selector múltiple en Flota (`app/dashboard/boats/page.tsx`, ancla
  `incluidos-barco`); los extras activos gratuitos se cargan con el barco
  y se guardan al crear/editar vía `guardarIncluidosBarco`.
- **`reserva_checklist_items`** (reserva, origen
  `incluido_barco|extra_reserva`, snapshot del nombre del extra, único por
  `(reserva_id, origen, extra_id)`, `completado_por`/`completado_el`): la
  función `private.sincronizar_checklist_reserva` + triggers en
  `lineas_reserva`, `barco_incluidos` y `reservas` la mantienen al día con
  backfill aplicado. RLS vía `private.reserva_accesible` más membresía de
  barco/plataforma/agencia. Conteos vivos al verificar: extras gratuitos
  0, incluidos 0, ítems de checklist 0; las reservas prepago sin detalle
  por extra quedan cubiertos por los incluidos de barco y por los extras
  añadidos después a `lineas_reserva`.
- **Acciones** `app/actions/checklist.ts` (Zod + membresía):
  `guardarIncluidosBarco({ barcoId, extraIds })` y
  `marcarChecklist({ itemId, completado })` (pone/limpia completer y hora).
- **UI**: `ChecklistReserva`
  (`app/dashboard/components/ChecklistReserva.tsx`) montado en la Vista
  Capitán, en la nueva pestaña «Preparación» del detalle de Reservas y con
  columna «Preparación» en `ResumenDashboard`. Portal del cliente: tipo
  `PortalIncluido={nombre}`, carga server en `app/client/[id]/page.tsx` y
  badges «Incluido de serie en tu barco · sin coste» en `PortalCliente.tsx`
  sin exigir Stripe de agencia.
- **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): pasos
  `checklist-inicio`, `incluidos-barco`, `checklist-reserva`,
  `checklist-capitan`, `exigir-stripe-agencia`, guía nueva de
  `/dashboard/extras` (`cabecera-seccion`, `mis-extras`, `extra-gratuito`)
  y texto de `stripe-config` actualizado a 0036; anclas en
  `/dashboard/extras` (`nuevo-extra`, `mis-extras`).
- **Tipos** regenerados a mano en `utils/database.types.ts` (44 tablas,
  9 enums, 76 relaciones) incluyendo `extras.es_gratuito`,
  `config_plataforma.exigir_stripe_agencia`, `barco_incluidos` y
  `reserva_checklist_items` con sus relaciones. Acuerdo único Marc → IMA
  Club confirmado vivo: `pct_comision=20.00`,
  `base_comisionable=barco_capitan_combustible_iva`,
  `flota_completa=true` y los 8 barcos de Marc.
- **Verificación de cierre**: puerta completa verde `TSC_EXIT=0 /
  ESLINT_EXIT=0 / BUILD_EXIT=0` (2026-12-15, 18:53–18:54). Corregidos los
  2 avisos ESLint del bloque: `react-hooks/set-state-in-effect` en
  `app/dashboard/boats/page.tsx` (carga de incluidos envuelta en función
  `async` dentro del efecto, mismo patrón que `fetchBoats`) y
  `react-hooks/exhaustive-deps` en `app/dashboard/config/page.tsx`
  (`[router, supabase.auth]` → `[router, supabase]`, cliente memoizado
  estable).

**THE TRIBE — Bloque C: finanzas corporativas, pagos a personal e historial
por trabajador (migración `0037`)**

- **`0037_the_tribe_finanzas_empresa_y_pagos_personal.sql`** aplicada en BD
  (verificado vivo vía MCP: 46 tablas públicas, `gastos_empresa=0`,
  `pagos_empleados=0`, `pagos` completado=7, `reservas=5`, `comisiones=3`,
  `barcos=8`; admin de plataforma `admin@boatingibiza.test`; IMA Club
  `agencia` VIP y Marc `armador` simple, con Marc como `puesto='coordinador'`
  en la empresa armadora). Crea `gastos_empresa` (categoría, concepto,
  importe, fecha, barco opcional, factura, notas) y `pagos_empleados`
  (empleado, tipo, concepto, importe, fecha, periodo, método, referencia;
  `estado` `pendiente|pagado|cancelado`). RLS de ambas:
  `private.es_admin_plataforma()` o `private.es_miembro(empresa_id)`.
- **Acceso cerrado a Marc y admin** (`utils/sesion.ts`): ruta
  `RUTA_FINANZAS='/dashboard/finanzas'`, `puedeVerFinanzas(contexto)` (admin
  de plataforma o empresa activa `armador` + `contextoPuedeMutarFinanzas`; el
  puesto real de Marc es `coordinador`, por eso no se compara con el literal)
  y guard en `resolverAccesoRuta` con motivo `'finanzas'` → `/dashboard`.
  Entrada en `DashboardShell` (icono `Wallet`, clave `finanzas`, solo si
  `puedeVerFinanzas`) e i18n `nav.finanzas` ES «Finanzas» / EN «Finances».
- **Acciones** `app/actions/finanzas.ts` (Zod + `ActionResult`):
  `CATEGORIAS_GASTO` y `TIPOS_PAGO_EMPLEADO` exportadas para la UI; guard
  `contextoPuedeGestionarFinanzas`; service-role
  `registrarMovimientoFinanzas` (`categoria='pago'`, `armador_id =
  empresaActivaId`); `crearGastoEmpresa`, `eliminarGastoEmpresa`,
  `crearPagoEmpleado` (valida membresía activa del empleado; nace
  `pendiente`), `marcarPagoEmpleadoPagado`, `cancelarPagoEmpleado` y
  `eliminarPagoEmpleado`, con `revalidatePath` de `/dashboard/finanzas` y,
  para pagos, también de `/dashboard/trabajadores`.
- **UI** `/dashboard/finanzas` (client): filtros mes/rango/barco, 6 KPIs
  (ingresos cobrados, comisiones devengadas, comisiones pagadas —histórico—,
  gastos operativos, pagos a empleados pagados/pendientes y beneficio neto),
  rentabilidad por barco (ingresos vía `pagos.linea_id → lineas_reserva →
  reservas.barco_id`, o `empresa_cobradora_id` igual a la activa; comisiones
  por nombre de barco) y por agente pagador (nivel `empresas.nivel_agente`:
  Joel VIP ≠ agentes simples de Marc), formularios rápidos de gasto y de
  pago a empleado, resumen por categoría, lista de gastos (con borrado) y
  lista de pagos a empleados (marcar pagado/cancelar/eliminar). Comisiones
  filtradas por `owner_id === empresaActivaId && estado !== 'anulada'`,
  fechadas por `fecha_charter`.
- **Historial por trabajador** (`/dashboard/trabajadores`): contador de
  salidas en la cabecera de cada ficha y sección expandible
  (`data-seccion-tour="historial-trabajador"`) con fecha, `clave_franja`,
  barco, rol a bordo (`reserva_tripulacion.rol_en_salida`) y estado de la
  reserva, combinando la tripulación por salida con el capitán legacy
  (`reservas.assigned_captain_id`). Los `pagos_empleados` de cada persona solo
  se consultan y se muestran si `puedeVerFinanzas` (Marc/admin). Anclas
  nuevas en la pantalla: `alta-colaborador`, `documentos-trabajador`,
  `dias-libres-trabajador`, `historial-trabajador`.
- **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): guía nueva de
  `/dashboard/finanzas` (9 pasos: `cabecera-seccion`, `filtros-finanzas`,
  `rentabilidad-barco`, `rentabilidad-agente`, `formulario-gasto`,
  `formulario-pago-empleado`, `resumen-categorias`, `lista-gastos`,
  `lista-pagos-empleados`) y guía de `/dashboard/trabajadores` (5 pasos,
  incluido `historial-trabajador`).
- **Tipos** regenerados con `npm run db:types` (snapshot actualizado):
  `gastos_empresa` y `pagos_empleados` tipados en
  `utils/database.types.ts`. Puerta de calidad del cierre en el commit del
  bloque (`tsc` + `eslint` + `build`).


**THE TRIBE — Bloque D: contrato del capitán y media alta resolución (`0038`)**

- **BD** (`0038_the_tribe_contrato_capitan_y_alta_resolucion.sql`, aplicada en
  BD): tabla `reserva_contratos` con `reserva_id` UNIQUE FK CASCADE,
  `capitan_id` nullable FK SET NULL, `capitan_nombre` requerido,
  `titular_nombre`/`titular_documento` requeridos, `texto_contrato`,
  `firma_datos` PNG (data URL ≤300000), `acompanantes` jsonb ≤30 y RLS vía
  `private.reserva_accesible(reserva_id)`; `config_armador.plantilla_contrato`
  sembrada con texto provisional editable; bucket `barcos-media` a 50 MiB con
  MIME de imagen/vídeo (`avatares` 5 MiB y `barcos-docs` 10 MiB intactos).
  Tipos regenerados: `plantilla_contrato` y `reserva_contratos` tipados.
- **Resolución en servidor** (`utils/contrato-capitan.ts`): capitán desde
  `reservas.assigned_captain_id` → tripulación `rol_en_salida='capitan'` →
  «Capitán asignado por THE TRIBE»; armador desde `barcos.empresa_id` y
  plantilla desde `config_armador.plantilla_contrato` (≥20 caracteres). El
  navegador **nunca** elige capitán ni texto.
- **Firma** (`POST /api/contratos/firmar`, `runtime='nodejs'`): Zod
  (titular ≥2, documento ≥3, acompañantes completos ≤30, firma PNG data URL
  ≤300000), rate limits por IP y por propuesta, service role, exige reserva
  pagada (`confirmada|en_curso|completada|pagada`), idempotente si ya está
  firmada, guarda snapshot y registra `movimientos_historial` con
  `categoria='reserva'` (las únicas categorías válidas son
  `reserva|pago|comision|cancelacion|incidencia`). Errores genéricos sin
  filtrar errores crudos de Postgres.
- **Gate del QR en servidor**: si no hay firma, el portal
  (`app/client/[id]/page.tsx` + `PortalCliente.tsx` + `FirmaContrato.tsx` con
  canvas táctil) **nunca** construye `checkinUrl` ni envía el `checkin_token`
  al navegador; los emails de confirmación y de recordatorio 24 h
  (`utils/emails.ts`) omiten el QR y enlazan al portal para firmar, y el
  detalle de Reservas (`data-seccion-tour="pase-qr"`) muestra «Pendiente de
  firma». Con firma, portal/emails/Reservas enseñan el QR real con titular,
  capitán y acompañantes. La pestaña legacy `contratos` de Reservas coexiste
  sin cambios.
- **Plantilla editable**: `guardarConfigArmador` (`app/actions/empresa.ts`,
  Zod + permiso de finanzas) acepta `plantillaContrato` opcional (vacío =
  conserva la vigente; ≥20 caracteres para guardar) y `ConfigArmador.tsx`
  la edita con ancla `config-armador`, conservando `enganche-config`.
- **Media alta resolución**: `utils/archivos-seguros.ts` exporta los límites
  de imagen 25 MB y vídeo 50 MB; los aplican `GestorMultimedia.tsx`,
  `PresentacionFlota.tsx` y `DisenoCaptacion.tsx` (bucket `barcos-media`
  50 MiB).
- **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): paso `pase-qr` de
  Reservas actualizado al gate y paso nuevo `config-armador` en
  Configuración, con anclas `pase-qr` y `config-armador` en pantalla.

**THE TRIBE — Bloque E: bandeja WhatsApp VIP y Centro de Canales Externos API/iCal (`0039`)**

- **BD** (`0039_the_tribe_whatsapp_inbox_y_canales_externos.sql`, aplicada en BD):
  `whatsapp_conversaciones` (empresa + telefono UNIQUE, `no_leidos`), `whatsapp_mensajes`
  (entrante/saliente con `meta_message_id` UNIQUE) y `canales_api_keys` (SHA-256 hex,
  prefijo visible, `activa`/`ultimo_uso_el`; la clave completa se entrega una sola vez),
  todas con RLS `private.es_admin_plataforma()` o `private.es_miembro(empresa_id)`;
  `barcos.ical_token` único con backfill
  `encode(extensions.gen_random_bytes(18),'hex')`. Tipos regenerados (50 tablas).
- **Webhook WhatsApp** (`app/api/whatsapp/webhook/route.ts`): `GET` verifica
  `hub.verify_token` contra `META_WEBHOOK_VERIFY_TOKEN`; `POST` (runtime nodejs) con
  service role resuelve la empresa por `empresas.meta_phone_number_id`, hace upsert
  de la conversación, inserta el entrante y suma `no_leidos`, con rate-limit por IP.
- **Bandeja VIP** (`/dashboard/whatsapp`, solo Joel VIP/Marc/admin): `puedeVerWhatsapp`
  en `utils/sesion.ts` (bloquea tripulación, capitán y agente simple; guard de ruta con
  motivo `whatsapp`, entrada en `DashboardShell` e i18n `nav.whatsapp`). Acciones en
  `app/actions/whatsapp-inbox.ts` (Zod, guard exclusivo): `obtenerConversacionesWhatsapp`,
  `obtenerMensajesWhatsapp`, `marcarConversacionLeida` y `responderWhatsapp` vía
  `utils/meta-whatsapp.ts` guardando el saliente y `revalidatePath`.
- **Chat de WhatsApp en Propuestas** (`/dashboard/proposals`, mismo permiso que la
  bandeja): `obtenerAccesoWhatsapp()` en `app/actions/sesion.ts` devuelve
  `{ puedeVer, empresaId }` con `puedeVerWhatsapp`, así que el botón
  `data-seccion-tour="chat-propuesta"` y el modal quedan ocultos al agente simple y a
  tripulación. `ChatModal.tsx` usa las nuevas acciones de `whatsapp-inbox.ts`
  `cargarHiloWhatsappPropuesta` y `enviarWhatsappPropuesta` (helpers
  `telefonoDePropuesta` y `enviarEnConversacion`), y los no leídos por fila cruzan
  `whatsapp_conversaciones.no_leidos` con el teléfono normalizado del cliente.
- **Centro de Canales** (`/dashboard/canales`, solo Marc/admin): `puedeVerCanales`
  (guard con motivo `canales`, entrada en shell e i18n `nav.canales`) y acciones en
  `app/actions/canales.ts` (Zod): `crearApiKeyCanales` (devuelve la clave una vez),
  `revocarApiKeyCanales` (`activa=false`, verifica empresa) y `regenerarTokenIcalBarco`.
- **APIs externas** (`utils/canales-externos.ts`): `GET /api/canales/flota` con API key
  (Bearer/`x-api-key`) devuelve la flota activa de la empresa con descripción, fotos,
  `modalidad_tarifa`, incluidos (`barco_incluidos`/`extras`), tarifas/temporadas,
  `ical_url` y ocupaciones en tiempo real (reservas `confirmada`/`en_curso` + TBC
  vigente y bloqueos desde hoy, con horas desde `franjas_horarias`). `GET
  /api/canales/ical/[token]` (admite sufijo `.ics`) genera el feed `text/calendar` por
  barco con `VEVENT` por reserva y TBC/bloqueo, `DTSTART`/`DTEND` con horas
  Europe/Ibiza→UTC (`Intl`, sin librerías) o día completo y plegado CRLF a 75
  caracteres; no publica precios ni datos de clientes.
- **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): guía nueva de WhatsApp
  (4 pasos: `cabecera-seccion`, `lista-conversaciones`, `hilo-conversacion`,
  `responder-whatsapp`) y guía nueva de Canales (6 pasos: `cabecera-seccion`,
  `crear-api-key`, `clave-nueva`, `lista-api-keys`, `feeds-ical`, `guia-conexion`),
  con anclas `data-seccion-tour` en ambas pantallas. Con esto THE TRIBE
  (Bloques A–E) queda completado.

**THE TRIBE — Bloque E (ampliación): sincronización entrante de canales `.ics` y webhook de reservas (`0042`)** —
**completada** (2026-12-16):

- **BD** (`0042_the_tribe_sincronizacion_entrante_canales.sql`, aplicada en BD):
  `canales_feeds_ical` (URL `.ics` por barco con `plataforma`, `activo`,
  `ultima_sincronizacion_el`, `ultimo_estado`, `ultimo_error` y `ultimo_resumen`
  jsonb; UNIQUE `(barco_id, url_ical)`), `reservas_externas` (una fila por
  reserva/bloqueo externo: `feed_id`, `plataforma`, `uid_externo`, fechas y horas,
  `clave_franja`, `importe`, `estado ∈ confirmada|cancelada`,
  `origen ∈ ical|webhook`, `datos_origen`; UNIQUE `(barco_id, plataforma,
  uid_externo)`) y `disponibilidad.reserva_externa_id` (FK `ON DELETE CASCADE`).
  RLS `private.es_admin_plataforma()` / `private.es_miembro(empresa_id)`.
  `scripts/schema-snapshot.txt` actualizado y tipos regenerados
  (`canales_feeds_ical`, `reservas_externas`, `disponibilidad.reserva_externa_id`,
  `disponibilidad_reserva_externa_id_fkey`).
- **Parser iCal** (`utils/ical-entrante.ts`): `urlIcalSegura` (solo `https://`,
  bloquea `localhost`, dominios internos e IPs privadas → anti-SSRF),
  `descargarIcal` (10 s de timeout y 2 MB de cuerpo) y `parsearEventosIcs`
  (RFC 5545 básico: plegado de líneas, `DTSTART`/`DTEND`, `VALUE=DATE`, `TZID`,
  `STATUS`), con las fechas normalizadas a Europe/Ibiza.
- **Motor de sincronización** (`utils/canales-sincronizacion.ts`):
  `sincronizarFeedsEmpresa(admin, empresaId, feedId?)` descarga cada feed activo,
  hace upsert de `reservas_externas`, bloquea las franjas con `aplicarBloqueos`
  y cancela (liberando sus bloqueos) las reservas del feed que desaparecen del
  `.ics`; `cancelarReservasDeFeed` y `liberarBloqueosDeReserva` para pausas/bajas;
  `diasDelRango` y `clavesDeBloqueo` (las franjas propias de la empresa mandan
  sobre el catálogo global). `aplicarReservaExternaWebhook` +
  `reservaExternaWebhookSchema` (Zod) para el webhook. Los bloqueos externos se
  guardan en `disponibilidad` con `estado='reservado'`, `franja_id` NULL (no choca
  con los índices únicos de las reservas reales) y `reserva_externa_id` para
  liberarlos con precisión.
- **Server Actions** (`app/actions/canales.ts`, guard `puedeVerCanales` + Zod):
  `crearFeedIcal` (valida la URL con `urlIcalSegura`), `alternarFeedIcal` (al
  pausar libera sus bloqueos), `eliminarFeedIcal` (libera y borra) y
  `sincronizarCanalesIcal` (devuelve `ResumenSincronizacion`).
- **APIs públicas**: `POST /api/canales/sincronizar` (Bearer/`x-api-key`, 30
  req/min por IP, `feedId` opcional por query o cuerpo; responde
  `{ ok, feeds, eventos, bloqueos, cancelados, errores, detalles }`) y
  `POST /api/canales/reservas` (webhook de reservas: 120 req/min, Zod → 422,
  `201` alta / `200` cancelación; `estado: "cancelada"` libera los bloqueos).
  `utils/canales-externos.ts` reutiliza `diasDelRango` y `GET /api/canales/flota`
  añade las reservas externas `confirmada` como ocupaciones
  `estado: canal:<plataforma>`.
- **Centro de Canales** (`/dashboard/canales`): 4 secciones nuevas con ancla
  `data-seccion-tour`: alta de calendario entrante (`feed-entrante-form`), lista
  de feeds con estado/error y acciones Sincronizar / Pausar / Eliminar
  (`feeds-entrantes`), tabla de reservas externas (`reservas-externas`) y guía
  del webhook con URLs y cabecera de API key (`guia-webhook`); pastilla en la
  cabecera con los calendarios activos.
- **Calendario de disponibilidad** (`/dashboard/calendar`): las franjas
  bloqueadas por un canal externo se pintan en ámbar con «Canal · <plataforma>»
  y su resumen, y el clic informa de que se liberan en el canal (no se borran a
  mano desde aquí). Anclas nuevas `selector-disponibilidad`,
  `franjas-disponibilidad` y `franja-canal-externo`.
- **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): 4 pasos nuevos en
  Canales (`feed-entrante-form`, `feeds-entrantes`, `reservas-externas`,
  `guia-webhook`) y guía nueva de Calendario (4 pasos).
- **Verificación** (2026-12-16): `tsc --noEmit` y
  `eslint app utils --format compact` sin errores ni avisos (`GATE_OK`), y
  `next build` con `EXIT=0` mostrando `/api/canales/reservas` y
  `/api/canales/sincronizar` en el manifiesto de rutas (`BUILD_OK`).

**Mantenimiento — Scroll seguro global en tutoriales (sin desplazamiento horizontal)** —
**completada** (2026-12-15): nuevo helper `utils/scroll-seguro.ts`
(`desplazarVerticalSuave` centra **solo en vertical** el ancestro scrolleable
más cercano —en el dashboard el contenedor `[data-tour="contenido"]` de
`DashboardShell`, porque la raíz es `h-screen`, no `window`— o `window` si no
hay ancestro, y `desplazarAlFinalVertical` para chats), sin tocar jamás
`scrollLeft` ni estilos/clases del elemento enfocado. Eliminado todo el scroll
nativo con alineación inline en `app/`:
`TutorialSeccionModal.tsx`, `TutorialModal.tsx` (spotlight y tarjeta se
renderizan solo en su propia capa `fixed z-[9999]` desde
`getBoundingClientRect()`, sin mutar el objetivo) y `ChatModal.tsx` (fondo del
contenedor de mensajes). Cabeceras y tarjetas blindadas en
`app/dashboard/**`: `PageHeaderNautico`, `HeroNautico`, cabecera de
`DashboardShell` (`main`, `header`, columna y contenedor de contenido con
`min-w-0`, `flex-wrap` y `overflow-x-clip`), cabecera y tarjeta de
`ResumenDashboard`, sección y grupos de `ItinerarioCalendar`, tarjetas de tabla
con ancla de tour (Flota, Clientes, Leads, Propuestas, Reservas, Tarifas,
Pagos, Comisiones, Configuración ×6 y `PanelAdmin`), cambiando
`overflow-hidden` → `overflow-x-clip` donde solo recorta esquinas. Botón
inactivo «Calendario» de `ToggleVistaItinerario` con contraste legible
(`slate-900` sobre `slate-50` con borde). Sin SQL ni cambios de lógica de
negocio ni de pasos de tutorial. Verificación: `tsc --noEmit` + `eslint app
utils` con `OK` (0 errores, 0 avisos) y `npm run build` limpio.

**Brief Técnico v1.0 (The Tribe Boats, migración `0044`) — capa de servidor, vista
mecánico, cron de pre-embarque y widget embed** — **completada la parte de servidor**
(2026-12-16):

- `utils/brief-v1.ts` (helpers puros): estados de flota
  (`operativo | en_mantenimiento | fuera_de_servicio`), cálculo del cierre de
  inventario (`necesario − sobrante = a cargar`, `calcularCierreInventario`,
  `resumenInventario`), estados de solicitud de depósito del broker,
  `ventanaSalidas(ahora, horas)` y constantes `TBC_MINUTOS_DEFECTO = 4320`,
  `HORAS_PREEMBARQUE_48H`, `HORAS_ALERTA_24H`.
- `app/actions/brief-v1.ts` (Server Actions con Zod y service role):
  `cerrarInventarioBarco`, `solicitarReposicionStock`, `registrarDepositoBroker`,
  `verificarDepositoBroker`, `actualizarEstadoFlota`, `registrarIncidenciaFlota`,
  `cerrarIncidenciaMecanica`, `importarIcsDesdeCanales`. Tipos corregidos con
  `TablesUpdate<'reservas'>` y guardas `empresa_id` nulo.
- Vista mecánico `/dashboard/mecanico` (`page.tsx` + `PanelMecanico.tsx`):
  estado de flota por barco, incidencias abiertas, alta y cierre de incidencias e
  historial mecánico (`barco_historial_mecanico`), con anclas
  `mecanico-flota`, `mecanico-nueva-incidencia`, `mecanico-incidencias`,
  `mecanico-cerrar-incidencia` y `mecanico-historial`. Gate de rol/ruta
  (`esMecanico`, `puedeVerMecanico`, `RUTA_VISTA_MECANICO`) en `utils/sesion.ts`
  y `proxy.ts`.
- Cron ARM (`app/api/cron/arm-emails/route.ts`): además de los 24 h pre/post
  charter, ahora envía el **pre-embarque T-48h** (`enviarPreEmbarque48h`, sella
  `reservas.preembarque_48h_el` cuando el envío va bien) y la **alerta interna
  T-24h** (`enviarAlertaInternaPreEmbarque`, sella `reservas.alerta_24h_el`), con
  ventanas `ventanaSalidas()` y filtro `IS NULL` para no repetir envíos. La
  alerta solo sale si el pre-embarque está incompleto (contrato sin firmar en
  `reserva_contratos.firmado_en` o sin filas en `pasajeros`).
- Widget embebible **`/embed/disponibilidad`** (`app/embed/disponibilidad/page.tsx`):
  ruta pública (el `proxy.ts` solo protege `/dashboard/*`), white-label con
  `brand_logo_url`/`brand_color`, **solo para empresas `nivel_agente = 'vip'`**,
  `?barco=<uuid>&dias=7|14|21|30`, tabla fecha × franja con estados
  `Libre / En proceso / Ocupado / No disponible` (TBC caducado = libre, barco no
  operativo = todo bloqueado) y sin ningún dato de clientes.
- `/dashboard/canales`: dos secciones nuevas con anclas
  `importar-ics` (`ImportarIcsManual.tsx`: subir `.ics` o pegar el contenido →
  `importarIcsDesdeCanales`) y `embed-disponibilidad` (`SnippetEmbed.tsx`:
  selector de barco/días, código `<iframe>` copiable y vista previa).
- Tutoriales (`utils/tutoriales-seccion.ts`): pasos ES/EN nuevos para
  `importar-ics` y `embed-disponibilidad` en `/dashboard/canales` y guía nueva
  completa de `/dashboard/mecanico` (6 pasos).
- **Verificación** (2026-12-16): gate completo `tsc --noEmit` +
  `eslint app utils --format compact` con `TSC_EXIT=0` y `ESLINT_EXIT=0`.
- **UI del Brief v1.0 (0044) — completada** (2026-12-16):
  - **Capitán** (`app/dashboard/capitan/CierreInventarioCapitan.tsx`, montado en
    `/dashboard/capitan` entre el escáner QR y la lista): selector de salida +
    pasajeros, checklist del paquete base (`necesario − sobrante = a cargar`,
    sobrante precargado del último `barco_inventario_cierre.items` del barco),
    checkbox de cargado, sustituto por línea, notas y notas especiales,
    «Cerrar inventario de carga» → `cerrarInventarioBarco`, aviso ámbar si el
    checklist baja del 100 % y formulario «Solicitar reposición» →
    `solicitarReposicionStock`. Anclas: `cierre-inventario`,
    `cierre-inventario-cerrar`, `cierre-inventario-reposicion`.
  - **Broker** (`app/dashboard/reservations/CobroDepositoBroker.tsx`, visible
    solo si `empresas.tipos` incluye `agencia`, en `/dashboard/reservations`):
    declaración de la transferencia (reserva, cliente, importe, método,
    referencia, fecha) → `registrarDepositoBroker` y lista de los últimos 10
    depósitos propios con estado y motivo de rechazo. Ancla
    `cobro-deposito-broker`.
  - **Admin** (`app/dashboard/admin/DepositosBrokerAdmin.tsx` + pestaña
    `depositos` de `PanelAdmin`, datos de la consulta
    `solicitudes_deposito_broker` en `admin/page.tsx`): saldo recalculado y
    motivo de rechazo por fila, «Aprobar»/«Rechazar» →
    `verificarDepositoBroker`. Ancla `depositos-broker-admin` (pestaña
    `data-tour-tab="admin-depositos"`).
  - **Tutoriales** (`utils/tutoriales-seccion.ts`): pasos ES/EN nuevos
    `cierre-inventario` (capitán), `cobro-deposito-broker` (reservas) y
    `depositos-broker-admin` (admin).
  - **Verificación** (2026-12-16): `tsc --noEmit` con `TSC_EXIT=0`.
- **Cierre del Brief v1.0 — TBC 72 h y ficha PDF white-label VIP (2026-12-16)**:
  - **Migración `0045_tbc_4320_default.sql`** (aplicada vía MCP): recalca
    `ALTER TABLE public.config_armador ALTER COLUMN minutos_tbc SET DEFAULT 4320`
    y alinea a 72 h las filas heredadas que seguían en 30/60 min
    (`UPDATE … SET minutos_tbc = 4320 WHERE minutos_tbc IN (30, 60)`; Marc y
    `THE TRIBE (Prueba)` pasaron de 60 → 4320). El campo sigue editable en
    `/dashboard/config` (`ConfigArmador.tsx` usa `TBC_MINUTOS_DEFECTO` como
    valor por defecto si la fila no existe); ni `private.lineas_propuesta` ni
    `public.reservar_tbc` fijan el valor en código. Sin cambios de columnas:
    `scripts/schema-snapshot.txt` y `utils/database.types.ts` no cambian.
  - **Ficha PDF white-label VIP (opción b, sin dependencias nuevas)**:
    `app/dashboard/boats/[id]/ficha-vip/page.tsx` (Server Component) +
    `BotonImprimirFicha.tsx` (`window.print()`). Hoja A4 vertical con
    `@page { size: A4 portrait; margin: 12mm }` y `@media print` (oculta barra
    de acciones, sombras y bordes; galería a 3 columnas). Pinta solo lo del
    barco (nombre, descripción, capacidad, modalidad de tarifa, incluidos de
    serie de `barco_incluidos` y galería de hasta 9 fotos) + logo
    (`brand_logo_url`), color (`brand_color`, validado como hex) y contacto
    comercial del agente VIP (`cliente_contacto_nombre/email/telefono`,
    `whatsapp_comercial` → `wa.me`). Nunca pinta marca ni datos de THE TRIBE
    (`marcaVisible()` descarta cualquier nombre que contenga «The Tribe»).
    Acceso en servidor con `puedeVerFichaVip()` (agencia `nivel_agente = 'vip'`
    o admin como vista previa) y `leerUuidDeRuta`; `resolverAccesoRuta` añade
    el motivo `ficha_vip` y resuelve la ruta antes de las reglas por tipo de
    empresa (bloquea a agente simple y tripulación aunque tenga permiso
    financiero); `app/dashboard/boats/layout.tsx` exime esa ruta del guard de
    flota usando `x-pathname`. Anclas `ficha-vip-hoja` y `ficha-vip-imprimir`.
  - **Botón de acceso**: en `/dashboard/proposals`, icono de ficha en la fila
    (`data-seccion-tour="ficha-vip"`, `Link` a `/dashboard/boats/<barcoId>/ficha-vip`
    en pestaña nueva), visible solo si la nueva Server Action
    `obtenerAccesoFichaVip()` (`app/actions/sesion.ts`) confirma `puedeVer`.
  - **Impresión del shell**: `DashboardShell` gana utilidades `print:` (raíz
    `print:block print:h-auto print:overflow-visible print:bg-white`, sidebar y
    header `print:hidden`, `main` y contenedor `print:overflow-visible`,
    contenedor `print:p-0`) para que solo se imprima la ficha.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`): paso ES/EN `ficha-vip` en
    `/dashboard/proposals`.
  - **Verificación** (2026-12-16): gate `tsc --noEmit` + `eslint app utils`
    con `TSC_EXIT=0`, `ESLINT_EXIT=0` y `GATE_OK`; `npm run build` limpio.
  - **Pendiente del Brief v1.0**: ninguno abierto.
- **Comisión por acuerdo en el alta de propuesta (2026-12-16)**:
  - Nueva Server Action `consultarComisionAcuerdo({ barcoId })` en
    `app/actions/empresa.ts` (Zod + `ResultadoAccion`): localiza el barco, lee el
    acuerdo vigente en `acuerdos_agencia` entre la **agencia activa** y el armador
    del barco y devuelve `{ acuerdoId, pctComision, baseComisionable }` o `null`.
    Solo lectura: no guarda nada.
  - En el modal «Nueva Propuesta» (`app/dashboard/proposals/page.tsx`), debajo de
    `Margen de agencia (€)` (que sigue arrancando en `0`), se pinta una nota
    interna (`data-seccion-tour="comision-acuerdo-propuesta"`) con la comisión
    por defecto del acuerdo y el importe estimado sobre el precio base
    (p. ej. `15 % → 217,50 €`), más los estados «selecciona un barco»,
    «consultando» y «Sin comisión por acuerdo configurada».
  - Claves i18n ES/EN (`propuestas.comision-acuerdo*`) y paso ES/EN
    `comision-acuerdo-propuesta` en `utils/tutoriales-seccion.ts`.
  - Solo panel del agente: la nota nunca se envía ni se pinta en `/client/[id]`.
  - **Verificación** (2026-12-16): gate `tsc --noEmit` + `eslint app utils` con
    `GATE_OK` y `npm run build` limpio (`BUILD_OK`).
- **Galería propia del agente VIP y botón `wa.me` para todas las agencias
  (2026-12-16, migración `0046`)**:
  - **Migración `0046_galeria_vip_y_boton_whatsapp_agente.sql`** (aplicada vía
    MCP): tabla `public.agencia_barco_media` (`id`, `agencia_id`→`empresas`,
    `barco_id`→`barcos`, `fotos_propias text[]`, `seleccion_ordenada text[]`,
    `updated_at`), `UNIQUE (agencia_id, barco_id)`, RLS activo con 4 políticas
    (`es_admin_plataforma() OR es_miembro(agencia_id)`). No toca
    `barcos.imagenes` (galería base del armador). `scripts/schema-snapshot.txt`
    y `utils/database.types.ts` actualizados.
  - **`app/actions/galeria-vip.ts`**: Server Action `guardarGaleriaVipBarco`
    (Zod: `barcoId` uuid y listas de hasta 40 URLs) con `resolverAgenciaVip`
    (`empresas.nivel_agente = 'vip'`; el admin opera sobre la primera agencia
    VIP), autorización por RLS sobre `barcos` (acuerdos de flota) y upsert en
    `agencia_barco_media`; revalida ficha VIP, flota y propuestas.
  - **Ficha A4 VIP** (`app/dashboard/boats/[id]/ficha-vip/page.tsx`): lee
    `agencia_barco_media` y pinta hasta 9 fotos con la convención «si
    `seleccion_ordenada` está vacía se usan las fotos base del armador».
    Nuevos `PanelFotosVip.tsx` (panel colapsable: subir fotos a bucket
    `barcos-media` en `<auth.uid()>/<barcoId>/vip-…` con Magic Bytes y 25 MB
    por archivo, incluir/quitar/reordenar/borrar, «Usar fotos base del
    armador») y `BotonTutorialFicha.tsx`. Anclas `fotos-vip`,
    `fotos-vip-toggle`, `fotos-vip-subir`, `fotos-vip-seleccion`,
    `ficha-vip-tutorial`.
  - **Portal del cliente** (`app/client/[id]/page.tsx`): si la agencia VIP
    guardó `seleccion_ordenada` para ese barco, esa es la galería; si está
    vacía se mantiene la lógica anterior (presentación de la agencia + fotos
    base del armador según `incluir_fotos_armador`).
  - **`utils/whatsapp-comercial.ts`** (nuevo módulo puro): `digitosWhatsapp`,
    `digitosWhatsappAgencia` (`whatsapp_comercial` con respaldo en
    `cliente_contacto_telefono`), `enlaceWhatsapp` y `enlaceWhatsappAgencia`;
    normaliza con `utils/telefonos`. Lo usan `/client/[id]` (botón «Abrir
    WhatsApp» + flotante) y `/inquire/[agenciaId]` (`whatsappNumero` →
    «Contactar por WhatsApp directo» y confirmación), así el botón sale para
    agencias `vip` y `simple`; `/inquire` selecciona ahora también
    `cliente_contacto_telefono`.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`): guía ES/EN nueva para
    `/dashboard/boats/<barcoId>/ficha-vip` (resuelta por
    `RUTAS_CON_GUIA_PROPIA` antes del emparejamiento por prefijo, para que no
    herede la guía de Flota).
  - **Verificación** (2026-12-16): gate `tsc --noEmit` + `eslint app utils` con
    `GATE_OK`; `npm run build` limpio.
- **Presupuesto estimado (€) en captación y Leads (2026-12-16)**:
  - **Base de datos**: `public.leads` ya tenía la columna `budget`
    (`numeric`, nullable) y está en `scripts/schema-snapshot.txt` y en
    `utils/database.types.ts`, así que **no se crea migración nueva** (no se
    duplica con `presupuesto_eur`).
  - **Formulario público** (`app/inquire/[agenciaId]/FormularioCaptacion.tsx`)
    y Server Action (`actions.ts`): campo numérico opcional «Presupuesto
    estimado (€)» (placeholder `2000`), validado con Zod (vacío o `null` →
    `null`; si viene informado, positivo y máximo 10.000.000) y guardado en
    `leads.budget`; la notificación interna resume el presupuesto cuando
    viene informado.
  - **Panel `/dashboard/leads`**: la tarjeta del lead muestra
    «💶 Presupuesto estimado: X €» cuando hay importe (clave i18n
    `leads.presupuesto-estimado` ES/EN) y el asistente IA recibe ese
    `budget` como contexto en `/api/generate-message` y en
    `app/actions/leads.ts`.
  - **Tutoriales ES/EN**: pasos `enlace-captacion`, `tabla-leads` y
    `asistente-ia` de `/dashboard/leads` actualizados; sin bloques nuevos,
    se mantienen las anclas `data-seccion-tour` existentes.
  - **Verificación** (2026-12-16): `tsc --noEmit` + `eslint app utils`
    (`GATE_OK`, 0 errores y 0 avisos) y `next build` con `EXIT=0`
    (`BUILD_OK`).
- **Acuerdos firmables armador ↔ agencia, calendario de consulta para agencias
  y depósito condicionado (2026-12-17, migración `0047`)**:
  - **Migración `0047_acuerdos_independientes_calendario_agencia_e_i18n.sql`**
    (aplicada en BD): `acuerdos_agencia` suma `puede_cobrar_deposito` (bool not
    null default false), `condiciones_texto` y las dos firmas
    (`firmado_armador_el/nombre`, `firmado_agencia_el/nombre`). El trigger
    `trg_proteger_firmas_acuerdo` (`private.proteger_firmas_acuerdo()`,
    `BEFORE INSERT/UPDATE`) lanza `42501` si un JWT de usuario intenta escribir
    las columnas de firma (la policy de UPDATE deja a la agencia tocar su
    acuerdo). `public.reservar_tbc` se redefine con la puerta de firma: sin las
    dos firmas la agencia no retiene franjas (`Acuerdo pendiente de firma: …`);
    armador y admin siguen exentos. `scripts/schema-snapshot.txt` y
    `utils/database.types.ts` regenerados.
  - **`utils/acuerdos.ts`** (nuevo, módulo puro cliente/servidor):
    `COLUMNAS_ACUERDO_FIRMA`, `AcuerdoParaFirma`, `BASES_COMISIONABLES` +
    `etiquetaBaseComisionable`, `acuerdoCubreBarco`,
    `acuerdoFirmadoPorArmador` / `PorAgencia`, `acuerdoFirmado`,
    `acuerdoAutorizaDeposito`, `acuerdoPendienteFirma*`,
    `motivoBloqueoDeposito` y las constantes `MOTIVO_DEPOSITO_*`.
  - **`app/actions/acuerdos.ts`** (nuevo): `guardarCondicionesAcuerdo`
    (condiciones del armador con opción `firmar`, que reinicia las firmas si
    cambian tras firmar) y `firmarAcuerdoAgencia` (solo tras la firma del
    armador; tripulación bloqueada) escriben las firmas con
    `createAdminClient()` porque el trigger las rechaza desde el navegador.
    `consultarAcuerdoBarco({ barcoId })` devuelve `EstadoAcuerdoBarco`
    (`{ requiereFirma, firmado, firmadoArmador, firmadoAgencia }`; armador del
    barco y admin exentos) y `consultarPermisoDepositoBroker()` el permiso
    global del broker.
  - **`/dashboard/acuerdos`**: `page.tsx` + `AcuerdosClient.tsx` nuevo, con
    cabecera propia, tarjeta por acuerdo (flota autorizada, comisión, base
    comisionable, permiso de depósito, condiciones y pastillas de firma),
    edición desplegable (`data-seccion-tour="editar-acuerdo"` con «Guardar
    condiciones» y «Guardar y firmar») y firma de la agencia. i18n `acuerdos.*`
    ES/EN y guía ES/EN de la sección (`cabecera-seccion`, `tarjeta-acuerdo`,
    `firmas-acuerdo`, `condiciones-acuerdo`, `firma-agencia`, `editar-acuerdo`,
    `edicion-acuerdo`, `firma-armador`).
  - **Propuestas** (`app/dashboard/proposals/page.tsx`): el modal «Nueva
    Propuesta» consulta `consultarAcuerdoBarco` al elegir barco y, si falta
    alguna firma, muestra el aviso ámbar
    `data-seccion-tour="acuerdo-sin-firmar-propuesta"` con enlace a
    `/dashboard/acuerdos` y deshabilita «Crear propuesta» (falla abierto si la
    consulta devuelve error). `app/api/generate-proposal/route.ts` y
    `app/actions/disponibilidad.ts` traducen el `Acuerdo pendiente de firma`
    de `reservar_tbc` a un mensaje accionable.
  - **Calendario** (`app/dashboard/calendar/page.tsx`): con empresa activa
    `agencia` y sin `armador` se activa `modoConsulta` — banner ámbar
    `data-seccion-tour="calendario-consulta"`, solo barcos con acuerdo firmado
    por ambas partes y sin acciones de bloquear/liberar. Todo el texto pasa a
    `t("calendario.*")` (ES/EN).
  - **Depósito del broker**: `app/actions/brief-v1.ts` valida con
    `motivoBloqueoDeposito` antes de declarar el depósito y
    `app/dashboard/reservations/CobroDepositoBroker.tsx` sustituye el formulario
    por el bloque ámbar `data-seccion-tour="deposito-bloqueado"` con el motivo y
    enlace a «Acuerdos» cuando `consultarPermisoDepositoBroker` lo deniega.
  - **Inicio y navegación**: tarjeta CRM en `app/dashboard/page.tsx`
    (`data-seccion-tour="inicio-crm"`, claves `inicio.crm-*`) con acceso a
    Leads y Clientes; `DashboardShell.tsx` coloca el CRM primero para agencias.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`): pasos ES/EN nuevos
    `inicio-crm`, `calendario-consulta`, `deposito-bloqueado`,
    `acuerdo-sin-firmar-propuesta` y `editar-acuerdo` con sus anclas
    `data-seccion-tour`.
  - **Verificación** (2026-12-17): `tsc --noEmit` + `eslint app utils`
    (`GATE_OK`) y `next build` limpio (`BUILD_OK`).
- **Ficha técnica extendida, seguro privado, calendario doble vista y acuerdos
  agrupados (2026-12-17, migración `0048`)**:
  - **Migración `0048_ficha_barco_portbase_calendar_y_acuerdos.sql`**
    (aplicada en BD): `barcos.ficha_extendida` y `barcos.seguro_privado` (jsonb
    `'{}'` por defecto, con `comment`), y consolidación de los acuerdos
    duplicados por par `(armador_id, agencia_id)` con índice único para que solo
    exista una fila por par. `scripts/schema-snapshot.txt` y
    `utils/database.types.ts` regenerados.
  - **`utils/ficha-barco.ts`** (nuevo, Zod + helpers puros):
    `fichaBarcoSchema`, `seguroPrivadoSchema`, `FICHA_EXTENDIDA_VACIA`,
    `SEGURO_PRIVADO_VACIO`, `normalizarFichaExtendida`, `normalizarSeguroPrivado`,
    `fichaAJson`, `seguroAJson` y `resumenFichaTecnica`. Campos: eslora, manga,
    calado, año, motor, potencia, velocidad crucero, puerto base, amenidades,
    incluye, no incluye, rutas de combustible y camarotes; seguro con
    aseguradora, póliza, vencimiento, cobertura, teléfono de asistencia y notas.
  - **`app/actions/ficha-barco.ts`** (nuevo): `guardarFichaBarco` y
    `guardarSeguroPrivado` con validación Zod y control de permisos (el seguro
    solo lo edita el armador o el admin).
  - **Flota** (`app/dashboard/boats/page.tsx` + `FichaBarcoPanel.tsx` nuevo):
    desplegable «Ficha técnica» por barco con todos los campos ampliados y el
    bloque «Seguro privado»; anclas `data-seccion-tour="ficha-tecnica"` y
    `data-seccion-tour="seguro-privado"`.
  - **Calendario** (`app/dashboard/calendar/page.tsx`): conmutador de vista
    `Por barco` / `Por día` (`data-tour-tab="calendario-barco"` /
    `data-tour-tab="calendario-dia"`, `data-seccion-tour="toggle-vista"`),
    rejilla flota × franjas del día (`mini-calendario`,
    `tarjeta-barco-calendario`, `vista-por-dia`, `fila-barco-dia`),
    bloque de reservas externas (`externas-dia`) y leyenda de estados
    (`leyenda-calendario`). Cada tarjeta abre el modal rápido de detalle
    (`modal-detalle-barco`, botón `ver-detalles-barco`) con fotos
    (`fotos-barco-detalle`), resumen de ficha (`resumen-ficha-barco`), tarifas
    (`tarifas-barco-detalle`) y CTA de propuesta (`cta-propuesta-barco`).
  - **Acuerdos agrupados**: `utils/acuerdos.ts` añade `AcuerdoPorPar`,
    `claveParAcuerdo`, `compararAcuerdosDelPar` (prioriza `flota_completa`,
    luego doble firma, luego más reciente) y `agruparAcuerdosPorPar<T>()`.
    `app/actions/acuerdos.ts` lo usa en la comprobación de firma por barco
    (`queCubren`) y en `motivoBloqueoDeposito`; `AcuerdosClient.tsx` deduplica
    la lista visible por par con `useMemo` sobre la empresa activa
    (`data-seccion-tour="lista-acuerdos"`).
  - **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): pasos nuevos
    `ficha-tecnica`, `seguro-privado`, `lista-acuerdos`, `toggle-vista`,
    `mini-calendario`, `tarjeta-barco-calendario`, `vista-por-dia`,
    `fila-barco-dia`, `externas-dia`, `leyenda-calendario`,
    `ver-detalles-barco`, `modal-detalle-barco`, `fotos-barco-detalle`,
    `resumen-ficha-barco`, `tarifas-barco-detalle`, `cta-propuesta-barco` y
    reescritura de `selector-disponibilidad`, con sus anclas
    `data-seccion-tour`/`data-tour-tab`.
  - **Verificación** (2026-12-17): `tsc --noEmit` con `TSC_EXIT=0`,
    `eslint app utils` y `next build` limpios.
- **Bloque 0049 (i18n calendario, alta de agencias colaboradoras, vista
  bilateral, contraste, branding y tramos 2027) — 2026-12-17**:
  - **i18n del calendario** (`utils/i18n.ts`): ~35 claves `calendario.*`
    (vistas, franjas, estados, leyenda, mini-calendario, modal de barco,
    depósito, tramo de temporada) y `calendario.portada` en ES y EN; el
    calendario (`app/dashboard/calendar/page.tsx`) ya no tiene literales.
  - **Tramos de temporada**: `utils/franjas.ts` añade `ordenarFranjasPorHora`;
    el calendario resuelve el tramo activo (`tramoVigente`) y cae a
    `franjasTramoAFranjas` cuando existe, con la pastilla dorada
    `data-seccion-tour="tramo-horario-activo"`. Los 5 tramos activos de 2027
    (5 franjas cada uno) están cargados en `temporada_tramos` /
    `temporada_tramos_franjas`. `listarFranjasCatalogo()` devuelve catálogo
    vacío mientras haya tramos activos, de modo que las 6 franjas generales
    quedan ocultas en Configuración y Tarifas (siguen siendo el respaldo de
    `consultarFranjasDisponibles`).
  - **Alta de agencia colaboradora + vista bilateral** (`app/actions/acuerdos.ts`,
    `app/dashboard/acuerdos/AcuerdosClient.tsx`): `crearAgenciaColaboradora()`
    crea agencia (reutilizándola si ya existe) + acuerdo borrador +
    responsable opcional, y `consultarContrapartesAcuerdos()` alimenta el
    bloque bilateral armador | agencia con el nombre real de cada empresa y la
    marca «· Tú» en el lado de la empresa activa. Claves `acuerdos.*` nuevas
    en ES/EN.
  - **Contraste y branding**: `app/globals.css` remapea utilidades oscuras
    heredadas dentro de `.lux-legacy`; `CAMPO`/`ETIQUETA` de Acuerdos pasan a
    tema claro; `app/dashboard/layout.tsx` selecciona `brand_logo_url` y solo
    lo pasa al shell cuando `nivel_agente === 'vip'` (white-label intacto),
    `DashboardShell.tsx` lo pinta con `onError` que cae al ancla estática.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): `cabecera-seccion` y
    `tarjeta-acuerdo` actualizados a 0048; pasos nuevos
    `nueva-agencia-colaboradora`, `form-nueva-agencia`, `guardar-nueva-agencia`
    y `vista-bilateral-acuerdo`; entrada de tramo de temporada en Calendario.
  - **Verificación** (2026-12-17): `tsc --noEmit` con `TSC_EXIT=0`,
    `eslint app utils` con `ESLINT_EXIT=0` y `next build` limpio.
- **Cierre THE TRIBE — branding oficial en SVG, tipografías Crog/Karl y
  franjas 2027 — 2026-12-17**:
  - **Branding oficial** en `public/brand/`: wordmarks
    `tribe-logo-white.svg`, `tribe-logo-black.svg` y
    `tribe-logo-soft-black.svg` e iconos `tribe-icon-black.png` /
    `tribe-icon-white.png` (los originales de diseño quedan en
    `.brand-source/`, fuera de git por peso; `.gitignore` lo excluye).
    `/login` pinta el wordmark blanco sobre el panel marino y el
    `soft-black` en la tarjeta móvil; `DashboardShell` usa
    `tribe-logo-white.svg` como marca por defecto y como fallback del logo
    VIP (`onError`); `app/layout.tsx` declara
    `icons.icon`/`icons.apple` con `tribe-icon-black.png`.
  - **Tipografías oficiales** (`app/globals.css`): `@font-face` de `Crog`
    (700/900) y `Karl` (300/400/700) desde `public/fonts/*.woff2`;
    `--font-display: 'Crog', 'Karl'…`, `--font-sans: 'Karl'…` aplicado a
    `body` y a los `h1` en Crog; se retira `Inter` de
    `next/font/google` en `app/layout.tsx`.
  - **Franjas 2027 y aviso «Mis franjas»**: `FranjasHorarias.tsx` gana el
    ancla `data-seccion-tour="mis-franjas"` y, sin franjas propias, muestra
    el aviso bilingüe (`config.franjas-vacio-titulo` /
    `config.franjas-vacio-detalle`) de que el horario vigente es el tramo
    de temporada 2027; `utils/i18n.ts` suma las claves ES/EN,
    `utils/tutoriales-seccion.ts` el paso `mis-franjas`,
    `sugerirPropuestaParaLead` (`app/actions/leads.ts`) resuelve las
    franjas del tramo vigente con respaldo en `FRANJAS_POR_DEFECTO` y
    `ConvertirPropuestaDrawer` reajusta la franja elegida si ya no existe
    en el tramo real. Revisión confirmada de `temporada_tramos` /
    `temporada_tramos_franjas` (5 tramos y 25 franjas de 2027).
  - **Verificación** (2026-12-17): `tsc --noEmit` + `eslint app utils`
    sin errores ni avisos (`GATE_BUILD_OK`) y `next build` con `EXIT=0`;
    cierre publicado con commit y push.
- **Bloque 0050 — Visibilidad global de flota del armador (migración `0049`) —
  2026-12-17**:
  - **Migración `0049_visibilidad_armador_flota_completa.sql`** (aplicada en BD):
    helpers SECURITY DEFINER `private.cliente_visible_flota(uuid)` y
    `private.empresa_colaboradora_flota(uuid)` + políticas SELECT **aditivas**
    `clientes_armador_flota_select` y `empresas_colaboradora_flota_select`. El
    armador (Marc/THE TRIBE) ve los clientes de toda su flota (propuesta/reserva
    en un barco propio, o cliente de agencia con acuerdo con su empresa) y los
    nombres de las agencias colaboradoras para etiquetar el origen. Las
    políticas de tenant no se tocan; verificado en BD (2 funciones + 2 políticas)
    y con datos reales: Marc pasa de 0 clientes propios a 9 visibles.
  - **Acceso y rutas**: `utils/sesion.ts` añade `esModoFlotaGlobal` y el tipo
    `AccesoVisibilidadFlota`; `/dashboard/clients` sale de `RUTAS_SOLO_AGENCIA`
    (queda `leads` y `productos`); `app/actions/sesion.ts` expone
    `obtenerAccesoVisibilidadFlota()` (`modoFlota`, `soloLectura`,
    `empresasPropias`, `empresaActivaId`); `DashboardShell.tsx` suma Clientes,
    Propuestas y Reservas al menú del armador.
  - **UI de origen y filtros**: `utils/origen-flota.ts`
    (`resolverOrigenFlota`, `mapaNombresEmpresas`, `propuestaEstaActiva`) y
    `app/dashboard/components/OrigenFlotaBadge.tsx` (pastilla verde «Directo» /
    violeta con el nombre de la agencia). Propuestas: conmutador
    Activas/Todas (`filtro-propuestas-flota`), pastilla de origen por fila y
    borrado oculto en solo lectura. Reservas: embed `propuestas (agencia_id)`
    (FK `reservations_proposal_id_fkey`) + pastilla de origen. Clientes: título
    de flota, aviso de solo lectura, alta/edición ocultas para el armador y
    contadores de reservas y propuestas por cliente.
  - **i18n y tutoriales** (`utils/i18n.ts`, `utils/tutoriales-seccion.ts`,
    ES/EN): claves `origen.*`, `flota.clientes-titulo/subtitulo`,
    `flota.aviso-solo-lectura`, `propuestas.filtro-activas/filtro-todas`,
    `clientes.propuestas-plural`, `comun.sin-propuestas-activas`; pasos
    `filtro-propuestas-flota`, `origen-propuesta`, `origen-cliente`,
    `aviso-flota-solo-lectura` y `origen-reserva`.
  - **Verificación** (2026-12-17): `tsc --noEmit` + `eslint app utils` sin
    errores (`GATE_OK`) y `next build` con `EXIT=0` (`BUILD_OK`);
    `scripts/schema-snapshot.txt` anotado (solo cubre `public`, sin cambios de
    columnas → `utils/database.types.ts` no se regenera).
- **Bloque 0050 — TBC por API de canales para IMA Club y terceros (migración
  `0050`) — 2026-12-17**:
  - **Migración `0050_reservas_externas_tbc_expira_el.sql`** (aplicada en BD vía
    MCP): `reservas_externas.expira_el timestamptz` (nullable), CHECK de
    `estado` ampliado a `confirmada | cancelada | tbc`, índice parcial
    `idx_reservas_externas_tbc_expira`, función
    `public.liberar_tbc_externas_expiradas()` (SECURITY DEFINER: borra las
    franjas `tbc` de `disponibilidad` del TBC vencido, marca la reserva
    `cancelada` y deja movimiento en `movimientos_historial`) y job `pg_cron`
    `liberar-tbc-externas-cada-minuto` (`* * * * *`). Verificado en vivo
    (columna, CHECK, job y función presentes; la función devuelve 0 con la BD
    al día). `scripts/schema-snapshot.txt` anotado y
    `utils/database.types.ts` regenerado (59 tablas, 9 enums, 113 relaciones,
    16 funciones).
  - **Webhook `POST /api/canales/reservas`** (`utils/canales-sincronizacion.ts`):
    `reservaExternaWebhookSchema` acepta `estado: 'tbc' | 'confirmada' |
    'cancelada'` (por defecto `confirmada`) y `expira_el` ISO opcional; sin
    `expira_el` se suman `config_armador.minutos_tbc` (4320 = 72 h por defecto)
    vía `minutosTbcDeEmpresa`. `aplicarBloqueos` escribe `disponibilidad` con
    `estado = 'tbc'` y `expires_at`, o `reservado` sin expiración al confirmar;
    `liberarBloqueosDeReserva` limpia antes de reaplicar (TBC → confirmada,
    cambios de fechas) y `registrarHistorialCanal` anota `reserva`/`cancelacion`
    en `movimientos_historial`. `expira_el` en pasado → 400; la nueva
    `buscarChoqueDeFranjas` impide pisar una reserva real (`reservado`) o un
    TBC de agencia (`tbc` + `agencia_reservada_id`) → 409. iCal e importación
    manual limpian `expira_el` (`null`).
  - **Lectura y UI**: `obtenerOcupaciones` (`utils/canales-externos.ts`) suma
    los TBC de canal como `tipo: 'tbc'`, `estado: 'canal:<plataforma>'` y
    `expira_el` (alimenta `GET /api/canales/flota` y
    `GET /api/canales/ical/[token]`, que titula `TBC · <barco>`). El calendario
    (`app/dashboard/calendar/page.tsx`) consulta `reservas_externas` en
    `confirmada | tbc`, descarta TBC vencidas y rotula la franja
    `<plataforma> · TBC` en ámbar. `/dashboard/canales` muestra el estado «TBC
    temporal» con su vencimiento y la guía del webhook documenta `tbc`,
    `expira_el`, la promoción y el 409.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): pasos `guia-webhook`
    y `reservas-externas` actualizados con TBC, vencimiento automático y job
    `liberar-tbc-externas-cada-minuto`.
  - **Verificación** (2026-12-17): `tsc --noEmit` + `eslint app utils` sin
    errores ni avisos (`GATE_OK`) y `next build` con `EXIT=0` (`BUILD_OK`);
    cierre publicado con commit y push.



- **Canales para agencia VIP + widget «Toda la flota» bilingüe — 2026-12-17**:
  - **Permisos** (`utils/sesion.ts`, `app/actions/canales.ts`): nueva
    `esAgenciaVip()` (empresa con tipo `agencia` y `nivel_agente = 'vip'`: Joel
    VIP e IMA Club) y `puedeVerCanales()` ampliado a admin, armador o agencia VIP
    (sigue cerrado a tripulación, mecánico y capitán); `RUTA_CANALES` abre
    `/dashboard/canales` a la agencia VIP. `guardCanales(contexto,
    { permitirAgenciaVip })` solo deja a la agencia VIP `crearApiKeyCanales` y
    `revocarApiKeyCanales` (clave sobre su `empresa_id`); feeds iCal, tokens,
    resync y webhook siguen siendo exclusivos del armador.
  - **`/dashboard/canales` vista agencia VIP** (`app/dashboard/canales/page.tsx`):
    `cargar()` detecta la vista y carga solo las API keys propias y los
    `acuerdos_agencia` de la agencia; filtra con `acuerdoFirmado` (doble firma) y
    `acuerdoCubreBarco` —la RLS `barcos_agencia_autorizada_select` no mira
    `firmado`— para construir la flota autorizada (`flota_completa` por
    `armador_id` o lista `barcos`). La pantalla oculta URLs iCal, calendarios
    entrantes, reservas externas, importación .ics, guía del webhook y guía de
    conexión; quedan la tarjeta «Crear API key» (copy adaptado a agencia), el
    widget y la cabecera/mensaje de no autorizado actualizados.
  - **Widget embebible** (`app/dashboard/canales/SnippetEmbed.tsx`,
    `app/embed/disponibilidad/page.tsx`): selector de ámbito con «Toda la flota»
    (`flota=1`), selector de idioma `es` / `en` (`lang`, textos y nombres de
    franja traducidos), `agencia=<id>` / `empresa=<id>` y `barco`; 7/14/21/30
    días. En modo agencia VIP el widget es white-label (logo y color de la
    agencia) y solo sirve barcos con acuerdo firmado por ambas partes; render
    multi-barco, franjas `tbc` con vencimiento y `no-img-element` desactivado en
    el logo.
  - **Tutoriales** (`utils/tutoriales-seccion.ts`, ES/EN): `cabecera-seccion`,
    `crear-api-key` y `embed-disponibilidad` actualizados con la vista de agencia
    VIP, «Toda la flota» y el selector de idioma.
  - **Verificación** (2026-12-17): `tsc --noEmit` + `eslint app utils` sin
    errores ni avisos (`GATE_OK`) y `next build` con `BUILD_OK`; cierre
    publicado con commit y push.


### 6.3 Módulos en progreso (WIP)

- Portal público del cliente (`/client/[id]`): ✅ server-side con service role
  (`0007`) y **pago con tarjeta** (`0008`). Requiere
  `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY` y
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`; sin ellas muestra avisos de
  configuración. Pendiente la prueba E2E con tarjetas de test y webhook.
- Acuerdo IMA Club ↔ Marc: **creado en `0005`** (flota completa, 20 % solo
  barco). Cambiar `pct_comision`/`base_comisionable` es un `UPDATE` sobre
  `acuerdos_agencia`.
- Permisos finos de §3.3 (plantilla por puesto + `permisos` jsonb): las
  políticas actuales separan por empresa y por rol de plataforma, no por acción.
- Vista capitán móvil: ✅ implementada en `0009` + `/dashboard/capitan`
  (salidas asignadas, check-in, cobro del saldo, propinas privadas y QR). Queda
  la prueba en móvil real con un capitán del piloto.
- **Cron de TBC**: ✅ desde `0018`, `pg_cron` ejecuta `liberar_tbc_expirados()`
  cada minuto (job `liberar-tbc-expirados-cada-minuto`); las Server Actions
  siguen liberando TBC al consultar o crear disponibilidad.


### 6.4 Pendientes inmediatos (Fase 1)

1. ✅ **Acuerdo IMA Club ↔ Marc** (`0005`): `acuerdos_agencia` con
   `flota_completa = true`, `pct_comision = 20`, `base_comisionable =
   'solo_barco'` y `config_armador` de Marc (`pct_deposito = 30`,
   `minutos_tbc = 60`). Valores editables por SQL; ninguna función los lleva
   fijos. (Brief v1.0 · `0045`: `minutos_tbc` alineado a 4320 = 72 h.)
2. ✅ **Motor TBC y Server Actions** (`0005`/`0006`): `reservar_tbc`,
   `liberar_tbc`, `liberar_tbc_expirados` y `barcos_disponibles`, más
   `app/actions/disponibilidad.ts` (Zod) y su uso en Propuestas y Calendario.
3. ✅ **Programar `liberar_tbc_expirados()`** (`0018`): job `pg_cron`
   `liberar-tbc-expirados-cada-minuto` cada minuto, idempotente y verificado en
   `cron.job_run_details`. Las Server Actions lo siguen llamando al consultar
   disponibilidad.
4. ✅ **Portal público server-side** (`0007`) y **generación de
   `lineas_reserva`** al aceptar la propuesta (fórmulas §6.3).
5. ✅ **Cobro con Stripe Connect** (`0008`): onboarding Express, tarjeta única
   con SetupIntent, *direct charges* por `empresa_cobradora_id`,
   `application_fee_amount` con la tasa, `pagos` con `stripe_ids`/
   `comision_stripe` y webhook firmado que confirma la reserva y genera la
   comisión pendiente.
6. ⏳ **Variables de entorno** en `.env.local`/Vercel (solo servidor salvo la
   publishable):
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `STRIPE_SECRET_KEY` (`sk_test_…`)
   - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_test_…`)
   - `STRIPE_WEBHOOK_SECRET` (`whsec_…`): en local con
     `stripe listen --forward-to localhost:3000/api/webhooks/stripe`; en Stripe,
     endpoint `https://<dominio>/api/webhooks/stripe` con eventos de cuentas
     conectadas.
7. ⏳ **Prueba E2E del criterio §13**: propuesta de IMA sobre un barco de Marc →
   TBC → aceptar → pagar con `4242 4242 4242 4242` → reserva CONFIRMADA,
   franja reservada sin duplicarse y comisión pendiente (20 % del barco).
8. ⏳ **Permisos finos §3.3** (plantilla por puesto + `permisos` jsonb) en las
   políticas de `private`.
9. ⏳ **Fase 2 — resto de operación** (`0009` cubre asignación + vista diaria +
   capitán): emails transaccionales y QR de check-in del cliente, incidencias y
   cambios operativos en la operación diaria, gestión de `dias_libres` y
   `documentos_trabajador` (aviso 30/7 días) desde el dashboard, cancelaciones y
   reembolsos, extras por proveedor y productos de agencia.
10. ⏳ **Prueba en móvil real de la vista capitán** (asignar salida → check-in →
    cobro del saldo → propina + QR) con un capitán del piloto antes de Fase 3.
11. ⏳ **Editor de políticas de cancelación y datos de trabajadores**: existe la
    semilla de `politicas_cancelacion` y `/dashboard/trabajadores` ya muestra
    documentación y días libres, pero falta la UI para editar los tramos, las causas
    de fuerza mayor, el texto legal, así como el alta de `documentos_trabajador` y
    `dias_libres`.
12. ⏳ **Probar los reembolsos con Stripe de test**: cancelación del armador
    (`refund_application_fee` para recuperar la tasa de 20 €) y cancelación de
    agencia con reembolso parcial según la política.
13. ✅ **Empresa activa explícita en las altas** (`app/actions/registros.ts`):
    `crearBarco`, `crearCliente`, `crearLead` y `crearPropuesta` resuelven la
    empresa activa de la cookie en el servidor y escriben `barcos.empresa_id`,
    `clientes.agencia_propietaria_id`, `leads.agencia_id` y `propuestas.agencia_id`;
    Flota, Clientes, Leads y Propuestas ya no insertan desde el navegador. El
    default de BD (`private.mi_empresa_principal()`) queda solo como respaldo para
    los INSERT que no pasan por estas acciones.
14. ✅ **Endurecimiento de seguridad previo al lanzamiento**: guard de rutas por rol
    en servidor (con `proxy.ts` + `x-pathname`), rate limiting por IP/propuesta en
    el portal y cabeceras HTTP. Detalle en §6.2 «Fase 3 — Hardening de seguridad».
    Queda para Fase 4: mover el rate limit a un almacén compartido
    (Redis/Upstash) y añadir CSP con nonces.
15. ⏳ **Probar el widget y Canales con agencias VIP reales**: entrar como Joel
    VIP (acuerdo con THE TRIBE firmado → widget con «Toda la flota») y como IMA
    Club (acuerdo con Marc aún sin firma → widget vacío hasta que ambas partes
    firmen), y revisar que `/embed/disponibilidad?agencia=<id>&flota=1&lang=en`
    renderiza la flota autorizada en inglés con logo y color de marca.

### Fase 4 — Motor ARM e incidencias operativas (`0021`)

1. ✅ **Motor de alertas operativas**: tabla `automatizaciones_log` con índice
   único de idempotencia, función `arm_detectar_alertas_operativas()` y job
   `pg_cron` `arm-alertas-operativas-cada-15m`. Verificado vía MCP: la primera
   ejecución creó la alerta de salida sin capitán y la segunda devolvió 0.
2. ✅ **Emails ARM 24 h**: plantillas `enviarRecordatorioPreCharter24h` y
   `enviarSeguimientoPostCharter24h` con branding y QR; `GET
   /api/cron/arm-emails` protegido con `CRON_SECRET` (o admin) e idempotente por
   `automatizaciones_log`; `vercel.json` con el cron diario `0 9 * * *`.
3. ✅ **Incidencias operativas**: `app/actions/incidencias.ts` (Zod) con
   enrutamiento automático a agencia + armador, cierre reservado a
   armador/coordinador/admin, formulario rápido en Operación y Vista capitán y
   panel “Automatizaciones ARM” en `/dashboard/admin`.
4. ⏳ **Variables de entorno del cron**: `CRON_SECRET` y `RESEND_API_KEY` en
   Vercel (Production y Preview). Sin `CRON_SECRET` el endpoint acepta sesión de
   admin; sin `RESEND_API_KEY` responde `ok: false` con motivo y no envía nada.
5. ⏳ **Prueba E2E de los emails ARM**: una reserva `confirmada` para mañana y
   una `completada` de ayer, ejecutar el endpoint y comprobar el correo en
   Resend, el QR del pase y que una segunda ejecución devuelve
   `omitidos` (idempotencia).
6. ⏳ **Aviso al coordinador por email**: hoy las alertas operativas crean
   `notificaciones` internas (campana del dashboard); si se quiere email/Slack
   del coordinador, reutilizar `utils/emails.ts` desde el job.

### Pasos de verificación del piloto (Fase 3 — IMA Club + Marc)

1. **Entorno**: en Vercel (Production y Preview) y `.env.local`, cargar
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`,
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`
   y `NEXT_PUBLIC_SITE_URL` (dominio público: de él sale el enlace del QR de
   embarque). Comprobar que el build de Vercel termina limpio.
2. **Stripe Connect (test)**: onboarding Express completo de IMA Club y Marc con
   `charges_enabled = true`; webhook apuntando a `/api/webhooks/stripe` con los
   eventos de cuentas conectadas.
3. **Datos del piloto**: flota de Marc, franjas y tarifas, acuerdo IMA ↔ Marc
   (20 % solo barco), políticas de cancelación de ambas empresas y extras del
   proveedor vinculados a su `empresa_proveedora_id`.
4. **Equipo**: un capitán y un marinero con membresía activa en IMA, documentos
   con caducidad (uno a menos de 30 días) y un día libre, para verificar los
   bloqueos de `asignar_trabajador` y las alertas de `/dashboard/trabajadores`.
5. **Flujo E2E (§13)**: lead → propuesta (crea el TBC) → aceptar → pago único con
   `4242 4242 4242 4242` → reserva **CONFIRMADA** + email con QR de embarque →
   abrir `/checkin/<token>` y comprobar que el pase es válido.
6. **Operación**: vista diaria, asignar capitán sin solapes, check-in con firma,
   cobrar el saldo en efectivo y en TPV (reserva **COMPLETADA**), registrar una
   propina privada y mostrar el QR de propinas del capitán.
7. **Comisiones**: el armador marca `pagada_armador` con fecha y referencia; la
   agencia confirma la recepción (`estado = 'pagada'`).
8. **Cancelaciones**: una del armador (100 %, con `refund_application_fee` para
   recuperar la tasa de 20 €) y otra de la agencia aplicando un tramo de su
   política; comprobar `reembolsos`, `pagos` reembolsados, comisión `anulada` y
   franja liberada en `disponibilidad`.
9. **Idempotencia**: forzar la confirmación desde el endpoint y desde el webhook y
   verificar que el email no se duplica (`reservas.email_confirmacion_el`).
10. **Aislamiento (§3.3)**: una agencia no ve clientes, propuestas ni comisiones de
    otra; el armador solo ve datos operativos de sus reservas; el capitán solo su
    vista; el proveedor solo sus extras.

### 6.5 Decisiones técnicas tomadas
_(registro corto de decisiones que no están en la especificación y que
conviene no contradecir sin motivo)_

- Uso de Server Actions de Next.js para mutaciones; API routes solo para
  webhooks (Stripe, Resend), endpoints internos autenticados (IA de leads) y
  endpoints públicos (página de pago).
- Cliente Supabase: `@supabase/ssr` con cookies, no `supabase-js` puro.
- Esquema completo en español snake_case según v3 §4, sin columnas `empresa_id`
  en `usuarios`: el vínculo usuario–empresa vive **solo** en `membresias` (N:M).
- Aislamiento multi-tenant con funciones `SECURITY DEFINER` en el esquema
  `private` (no expuesto por PostgREST, `search_path = ''`, `EXECUTE` solo para
  `authenticated`). Evita la recursión de RLS en `membresias` sin abrir RPC.
- Ninguna política para `anon`: el portal público usa Server Components y Server
  Actions con service role validando el UUID de la propuesta.
- `config_plataforma` se lee de tabla, nunca del código.
- Índice único en `disponibilidad` (`barco_id`, `fecha`, `clave_franja`) para
  impedir dobles reservas; el solape real (Full Day ⇄ Morning/Afternoon) lo
  resuelve `reservar_tbc` con las horas de `franjas_horarias`.
- El TBC se serializa con `pg_advisory_xact_lock` por barco+fecha y se guarda en
  `disponibilidad` (`estado = 'tbc'`, `expires_at`, `agencia_reservada_id`).
  Los bloqueos manuales del armador usan `estado = 'bloqueado'` (sin expiración).
- En el piloto el TBC se crea **al crear la propuesta** (borrador) para no
  ofrecer una franja sin retenerla; v3 §5.2 lo sitúa al enviar/aceptar. Pendiente
  validar con negocio si se mueve al botón “Enviar” en Fase 1.
- Las RPC de disponibilidad viven en `public` (PostgREST las expone como
  `supabase.rpc`), pero son `SECURITY DEFINER`, `search_path = ''` y solo
  `authenticated`; la lógica interna sigue usando `private.*`.
- Tipos generados con `npm run db:types` a partir de
  `scripts/schema-snapshot.txt`, porque el CLI de Supabase no está instalado y
  el endpoint OpenAPI de PostgREST exige clave secreta.
- La empresa activa del usuario se resuelve en BD
  (`private.mi_empresa_principal()`), no en el frontend: los defaults de
  `clientes.agencia_propietaria_id`, `propuestas.agencia_id`, `leads.agencia_id`
  y `barcos.empresa_id` la aplican antes de evaluar el RLS.
- `reservas` y `propuestas` guardan la franja como `clave_franja text`
  (coincidiendo con `disponibilidad.clave_franja`), no como `franja_id uuid`:
  los slots se comparan por solape de horas en la UI.
- `propinas.capitan_id` se autocompleta con el usuario autenticado hasta que la
  vista capitán (Fase 2) permita elegir el capitán real de la salida.
- El cobrador “plataforma” se representa con `lineas_reserva.empresa_cobradora_id
  = NULL` (no hay fila de empresa plataforma); el importe sale de
  `config_plataforma.tasa_reserva`.
- `reservas.total_price` = pago inicial (suma de `lineas_reserva`) + saldo del
  barco. Las líneas guardadas son lo que el cliente paga hoy (v3 §6.2–6.3).
- La aceptación es **solo tras el cobro**: `confirmar_pago_propuesta` valida el TBC
  y es idempotente por `proposal_id` mediante `FOR UPDATE` sobre la propuesta (no
  hay `UNIQUE` en `reservas.proposal_id`). `aceptar_propuesta` se retiró en `0020`
  para que no pueda existir una reserva sin pago.
- El portal público no usa `anon` ni websockets: lectura en Server Component y
  mutaciones en Server Actions con service role validando el UUID.
- Stripe: **direct charges** en la cuenta conectada de cada cobrador; la tasa se
  retiene como `application_fee_amount` en el cargo primario (barco o agencia) y
  la línea de plataforma (cobrador `NULL`) no genera un cargo propio.
- La tarjeta se captura con un **SetupIntent** en la plataforma y se clona en
  cada cuenta (`paymentMethods.create` con `stripeAccount`; Stripe Node v23 usa
  camelCase en las `RequestOptions`).
- En `stripe@23` `allowed_payment_method_types` y `automatic_payment_methods` son
  **excluyentes**: se envía solo `allowed_payment_method_types: ['card']` en el
  SetupIntent (si se mandan ambos, Stripe responde *“You may only specify one of
  these parameters”*).
- `/api/stripe/cobrar` exige un SetupIntent `succeeded` con metadata de la misma
  propuesta y usa `idempotencyKey` por intento/grupo; los reembolsos también.
- `pagos` registra **un completado por línea** justo al confirmar (dentro de la
  RPC atómica). Los intentos que fallan antes de existir reserva se auditan con
  `reserva_id = NULL` (`status` `fallido`/`reembolsado` y `stripe_ids.propuesta_id`),
  así nunca se confunden con cobros de una reserva real.
- Comisión única por reserva (índice único) calculada con `acuerdos_agencia`;
  queda `pendiente` hasta la liquidación manual (v3 §7). Se genera dentro de
  `confirmar_pago_propuesta` y `finalizarReservaSiPagada` la respeta
  (`ON CONFLICT (reserva_id) DO NOTHING`) para no duplicarla.
- `propuestas.base_price` guarda el **precio del barco** (tarifa del armador) y
  `total_price` la suma con el **margen de agencia**
  (`crearPropuesta({ margenAgencia })`). Es lo que `private.lineas_propuesta`
  desglosa como línea `tarifa_agencia` en el pago único.
- La sugerencia de la conversión de leads usa `OPENAI_API_KEY` si está configurada
  y, si no, `DEEPSEEK_API_KEY` (proveedor que ya usan los endpoints de IA). Sin
  ninguna de las dos, el mensaje se compone con los datos reales de barco, fecha,
  franja y tarifa, sin llamar a servicios externos.
- **Teléfonos en formato internacional** `+<prefijo><dígitos>` (sin espacios):
  el selector de prefijo es solo UI (`utils/telefonos.ts`) y la validación Zod
  exige `+` y 7–20 caracteres. Los teléfonos heredados sin prefijo se normalizan
  a `+34…` al convertir un lead antiguo en cliente.
- **La tasa de plataforma se calcula entero en la base de datos**
  (`private.lineas_propuesta`): `config_plataforma.tipo_tasa_reserva` decide entre
  `tasa_reserva` (€) y `pct_tasa_reserva` sobre (precio del barco + margen de
  agencia). El panel admin solo actualiza la configuración: ninguna fórmula ni
  importe vive en TypeScript (regla §8).


### 6.6 Deuda técnica conocida

- **Contraseñas filtradas (Leaked Password Protection).** La app valida la
  política local (`utils/passwords.ts`: 10+ caracteres, mayúscula, minúscula,
  número y lista negra de las más comunes), pero la comprobación contra
  **HaveIBeenPwned** es una opción del proyecto de Supabase y hay que activarla a
  mano en *Authentication → Providers → Email → Prevent use of leaked
  passwords*. Queda anotado para el paso a producción.
- **CSP con nonces.** La cabecera de la Fase 8 usa `'unsafe-inline'` en
  `script-src`/`style-src` porque Next.js inyecta el bootstrap y los tokens de
  Tailwind en línea. Endurecerla con `nonce` + `strict-dynamic` exige firmar la
  respuesta en `proxy.ts`; el resto de directivas (`object-src 'none'`,
  `base-uri 'self'`, `frame-ancestors 'none'`) ya está cerrado.
- **`APP_ENCRYPTION_KEY`.** El cifrado AES-256-GCM de los tokens usa
  `APP_ENCRYPTION_KEY` y, si no existe, cae en `SUPABASE_SERVICE_ROLE_KEY`. En
  producción conviene definir la clave propia (y rotarla con un recifrado
  guiado), porque cambiarla deja ilegibles los tokens ya guardados (el envío por
  WhatsApp lo detecta y pide volver a pegar el token).
- **`SUPABASE_SERVICE_ROLE_KEY` y CSP en local.** Sin la service role el portal
  público, la captación y el pase de embarque muestran su aviso de configuración;
  y como la CSP permite `'unsafe-eval'` solo en desarrollo, cualquier prueba con
  `next build && next start` debe hacerse en HTTPS o el `upgrade-insecure-requests`
  de producción forzará el esquema.
- **Columnas en inglés que v3 §4 no nombra explícitamente.** La deuda listada
  antes (nombres de tenant, fechas, franjas y FKs) quedó cerrada en la migración
  `0004`. Quedan en inglés, fuera del alcance de esa migración:
  `clientes.phone/nationality`, `pagos.type/method/amount/status`,
  `tarifas.price/discount_pct/route`, `propuestas.base_price/extras_price/
  discount/total_price/status`, `reservas.proposal_id/total_price/status/
  assigned_captain_id`, `pasajeros.first_name/last_name/document_id`,
  `tareas/incidencias/contratos.reservation_id`, `extras.name/description/
  price/is_active`, `comisiones.agency_id/owner_id/base_amount/
  commission_amount`, `conversaciones.client_id/channel` y los campos de
  contacto de `leads`. Se unificarán por bloques en Fase 2 (importes/estados)
  para no romper la página de pago única de Fase 1.
- `temporadas` (4 filas, referenciada por `tarifas.temporada_id`) y
  `publicaciones_marketing` no figuran en v3 §4; se conservan por datos y por el
  módulo de marketing del dashboard. Hay que decidir si se documentan en v3 o se
  eliminan en Fase 2.
- El RLS de `extras` sigue siendo de catálogo global (`private.autenticado()`)
  aunque ya existe `empresa_proveedora_id`: falta la política por proveedor en
  Fase 2.
- `app/api/generate-proposal` ya no usa la anon key: exige sesión, valida con Zod
  y crea el TBC; queda cubierto en §6.2.
- ✅ El portal público valida UUID + estado de la propuesta y, desde el hardening,
  tiene **rate limiting en memoria** por IP y por propuesta (`utils/rate-limit.ts`)
  en `/api/stripe/cobrar`, `crearSetupIntentPago` y `enviarMensajeCliente`. Sigue
  sin token adicional: quien tenga el enlace ve la propuesta, así que en Fase 4
  conviene un token efímero por cliente y pasar el límite a un almacén compartido.
- **Chat interno del portal retirado (Bloque 1 de la Fase 7):** `/client/[id]` ya
  no envía mensajes; el contacto es **WhatsApp Directo**. `enviarMensajeCliente`
  (`app/client/[id]/actions.ts`) y las tablas `conversaciones`/`mensajes` ya no
  los usa ninguna pantalla: el `ChatModal` de `/dashboard/proposals` pasó a leer
  y escribir en `whatsapp_conversaciones` / `whatsapp_mensajes` (Bloque E,
  2026-12-16), así que se conservan solo como histórico y se pueden eliminar en
  un bloque posterior junto con su rate limiting.
- En el piloto los extras de la propuesta se agregan en una sola línea al armador
  (no hay detalle por extra en `propuestas`); el desglose por proveedor llegará
  cuando la UI permita elegir extras al crear la propuesta.
- `SUPABASE_SERVICE_ROLE_KEY` no está en `.env.local`: hay que añadirla (solo
  servidor) para que el portal y las Server Actions funcionen.
- `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`,
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` y `STRIPE_WEBHOOK_SECRET` no están en
  `.env.local`: el portal/pago muestran avisos hasta configurarlas.
- ✅ Los cargos ya **no** usan `allow_redirects: 'never'` (Fase 4, 3D Secure): los
  PaymentIntent se crean con `automatic_payment_methods` y, si el banco responde
  `requires_action`, `PagoUnico.tsx` completa la autenticación con
  `stripe.handleNextAction`. Falta validarlo de punta a punta con tarjetas de
  test que fuercen 3DS (`4000 0027 6000 3184`) y con el webhook en *Live Mode*.
- `config_plataforma.quien_asume_stripe` aún no se aplica: solo se registra
  `pagos.comision_stripe`; falta decidir si la asume empresa o plataforma.
- No hay reembolsos automáticos por cancelación (v3 §8) ni reintento asíncrono de
  cargos fallidos: quedan para Fase 2.
- **Plantilla de contrato provisional (`0038`).** `config_armador.plantilla_contrato`
  quedó sembrada con un texto provisional editable en Configuración; Marc/asesoría
  legal debe sustituirla por el texto definitivo del contrato a nombre del capitán
  antes del paso a producción. Sin plantilla válida (≥20 caracteres) el portal no
  permite firmar y el QR permanece bloqueado.
- **Pestaña legacy `contratos` en Reservas.** Coexiste con `reserva_contratos`
  (contrato electrónico a nombre del capitán, gate del QR) sin cambios; decidir en
  un bloque posterior si se retira o se unifica, para no romper el histórico.
- Permisos finos de la matriz §3.3 (puesto + `permisos` jsonb) todavía no se
  aplican en las políticas: hoy se separa por empresa y por rol de plataforma.


---

## 7. Convenciones de código

- **Estructura de carpetas Next.js App Router:** `app/(auth)`, `app/(dashboard)`,
  `app/(public)` para separar contextos.
- **Componentes de servidor por defecto**, cliente solo cuando haga falta
  (`"use client"` justificado).
- **Validación con Zod** en todos los inputs que llegan del cliente.
- **Server Actions** para mutaciones; API routes solo para webhooks (Stripe,
  Resend) y endpoints públicos (página de pago).
- **Tipos generados** desde Supabase en `utils/database.types.ts` con
  `npm run db:types` (snapshot del esquema en `scripts/schema-snapshot.txt`).
- **Nombres de tablas y columnas en español, snake_case** (coherente con la
  especificación funcional).
- **Regla permanente de sincronización de tutoriales:** cada vez que se cree,
  modifique o elimine un segmento, botón o flujo funcional en cualquier pestaña
  de `/dashboard/*`, es obligatorio crear o actualizar sus pasos correspondientes
  en `utils/tutoriales-seccion.ts` (en español e inglés) antes de cerrar el
  bloque, reflejando los nuevos anclajes con `data-seccion-tour="..."`.
- **Componentes UI:** _(rellena: shadcn/ui, Tailwind, otro...)_

---

## 8. Cómo trabajar conmigo (instrucciones para la IA)

- Si una petición contradice la especificación funcional v3.0, **avísame
  antes de implementar** y explícame la contradicción.
- Si un importe o porcentaje va a quedar fijo en el código, **para y propón
  leerlo de la tabla de configuración correspondiente**.
- Antes de crear una tabla nueva, **consulta el esquema de Supabase vía MCP**
  para no duplicar ni contradecir lo existente.
- Antes de proponer cambios en `disponibilidad` o `pagos`, revisa §5.3, §6 y
  §8 de la especificación (son las zonas más delicadas del negocio).
- Cuando termines un bloque de trabajo, **recuérdame actualizar la §6 de este
  archivo** (estado actual).
- **Sincronización de tutoriales (obligatorio):** cada vez que se cree, modifique
  o elimine un segmento, botón o flujo funcional en cualquier pestaña de
  `/dashboard/*`, crea o actualiza sus pasos en `utils/tutoriales-seccion.ts`
  (español e inglés) y sus anclajes `data-seccion-tour="..."` antes de cerrar el
  bloque.