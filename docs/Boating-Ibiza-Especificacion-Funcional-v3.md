# Boating Ibiza — Especificación funcional para desarrollo

**Versión:** 3.0 (sustituye al Resumen maestro v2.0 del 23/10/2026)
**Fecha:** 13 de noviembre de 2026
**Propietario del producto:** Joel Cevallos Macias
**Destinatario:** equipo de desarrollo (desarrollador + IA)
**Estado:** lógica de negocio cerrada; lista para el modelo de datos definitivo y la Fase 1.

---

## 0. Qué cambia respecto a la v2.0

| Tema              | v2.0                               | v3.0                                                                                                                             |
| ----------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Empresas          | IMA Club y la plataforma mezcladas | **Dos negocios separados.** Boating Ibiza es la plataforma; IMA Club es una agencia más dentro de ella (la primera y principal). |
| Tasa de 20 €      | "Ingreso de IMA Club"              | **Ingreso de Boating Ibiza.** Se aplica a todas las reservas.                                                                    |
| Cobro             | Stripe Checkout genérico           | **Stripe Connect.** Cada empresa cobra en su propia cuenta y la plataforma retiene su tasa como *application fee*.               |
| Tarifa de agencia | Margen dentro del precio           | Cada agencia puede cobrar **su propia tarifa con su propia cuenta**, en la misma página de pago.                                 |
| Roles             | 6 roles fijos                      | Se añaden **Proveedor de servicios** y un sistema de **trabajadores con permisos activables** para todas las empresas.           |
| Extras            | Lista simple                       | Los publican los proveedores de servicios y pagan **comisión a la plataforma**.                                                  |
| Villas y packs    | No existían                        | **Productos propios de agencia**, visibles solo para la agencia que los crea.                                                    |
| TBC               | Máximo 30 min                      | La duración la configura **cada armador**.                                                                                       |
| Cancelaciones     | No definidas                       | Política **configurable por empresa**. Si cancela el armador, reembolso íntegro.                                                 |
| Propinas          | Registro del capitán               | Efectivo: registro privado. Tarjeta: **link o QR del propio capitán**; la plataforma no toca ese dinero.                         |
| Contacto          | —                                  | El teléfono del capitán nunca se muestra al cliente.                                                                             |
| Idioma            | ES/EN/FR/IT                        | **Inglés** principal para el cliente. Interfaz interna en ES/EN. Los demás idiomas, más adelante.                                |

---

## 1. Visión y alcance

**Boating Ibiza** (nombre provisional) es una plataforma SaaS náutica donde:
- los **armadores** gestionan su flota, disponibilidad, precios, personal y cobros;
- las **agencias** gestionan clientes, propuestas, reservas y confirmaciones con su propia marca;
- los **proveedores de servicios** ofrecen extras;
- el **cliente final** reserva y paga sin esperar a que nadie le genere un link a mano.

**IMA Club** es la agencia principal y el primer usuario real. Todo lo específico de IMA (villas, packs, agentes de IA, marketing) se construye como **configuración o productos de agencia**, nunca como lógica fija en el código de la plataforma.

**Principio de diseño:** multiempresa desde la base de datos (cada registro pertenece a una empresa y los permisos se aplican con Row Level Security en Supabase), aunque al principio solo opere IMA Club con un armador.

---

## 2. Actores

| Actor | Qué es | Cómo gana o paga |
|---|---|---|
| **Plataforma (admin)** | Boating Ibiza | 20 € por reserva + comisión sobre extras |
| **Armador** | Empresa dueña de barcos | Cobra el precio del barco en su cuenta de Stripe |
| **Agencia** | Trae al cliente (IMA Club u otras) | Comisión pactada con el armador (liquidación manual) + tarifa propia opcional |
| **Proveedor de servicios** | Catering, eFoil, Seabob, DJ, fotógrafo… | Cobra sus extras; paga comisión a la plataforma |
| **Trabajador** | Personal de cualquier empresa | — |
| **Cliente titular** | Quien reserva | Paga |
| **Pasajero** | Acompañante | — |

---

## 3. Usuarios, empresas y permisos

### 3.1 Empresas
Una empresa tiene uno o varios **tipos**: `armador`, `agencia` o `proveedor_servicios`. Una misma empresa puede ser armador y agencia a la vez (por ejemplo, un armador que también vende directo).

Cada empresa tiene:
- Datos fiscales.
- Branding (logo, colores, remitente de email) para confirmaciones.
- Cuenta de Stripe Connect.
- Políticas de cancelación.
- Contactos para el cliente.

### 3.2 Trabajadores
- **Puestos:** capitán, marinero/azafata, coordinador de oficina, mantenimiento/limpieza, comercial (agencias) y personal de servicio (proveedores).
- **Permisos activables por persona.** El puesto solo da una plantilla de permisos por defecto; cada empresa activa o desactiva permisos sueltos.
- **Disponible para todos los tipos de empresa:** armadores, agencias y proveedores de servicios.
- **Dinero:** lo único que ve un trabajador es el **importe pendiente de cobrar en la salida**. Nunca ve precios, comisiones, márgenes ni pagos.
- **Documentación:** titulaciones náuticas, certificados médicos y seguros, con fecha de caducidad y aviso automático (por ejemplo, 30 y 7 días antes).
- **Días libres:** los asigna la empresa. El trabajador no marca disponibilidad.
- **Solapes:** la plataforma impide asignar a una persona a dos salidas que se crucen en el tiempo.
- **Arquitectura preparada para freelance:** un usuario puede pertenecer a **varias empresas** (relación N:M usuario–empresa). El control de solapes debe funcionar entre empresas. Esto es la base de la futura bolsa de trabajo (§12).

### 3.3 Matriz de permisos (por defecto)

✅ = sí · 🔸 = solo lo suyo o lo asignado · ❌ = no

| Acción | Admin | Armador | Agencia | Prov. servicios | Capitán | Coordinador | Cliente |
|---|---|---|---|---|---|---|---|
| Gestionar empresas y tasas | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Crear y editar barcos, precios, depósito, TBC | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Aceptar agencias y dar acceso a barcos | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Ver disponibilidad | ✅ | ✅ | 🔸 barcos autorizados | ❌ | 🔸 | 🔸 | ❌ |
| Crear TBC y propuestas | ❌ | ✅ | ✅ | ❌ | ❌ | 🔸 | ❌ |
| Ver ficha del cliente | auditoría | 🔸 sus reservas | 🔸 sus clientes | 🔸 nombre y extras | 🔸 nombre y pasajeros | 🔸 | 🔸 la suya |
| Ver precios y comisiones | ✅ | ✅ | 🔸 sus acuerdos | 🔸 sus extras | ❌ | ❌ | 🔸 lo que paga |
| Ver pendiente de cobro de la salida | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| Publicar extras | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| Crear productos propios (villas, packs) | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Asignar trabajadores | ❌ | ✅ | ✅ | ✅ | ❌ | 🔸 si tiene permiso | ❌ |
| Registrar propinas | ❌ | ❌ | ❌ | ❌ | 🔸 solo él las ve | ❌ | ❌ |
| Abrir incidencias | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Cerrar incidencias | ✅ | ✅ | ❌ | ❌ | ❌ | 🔸 si tiene permiso | ❌ |
| Liquidar comisiones | ❌ | ✅ marca pagada | ✅ confirma recibida | ❌ | ❌ | ❌ | ❌ |

Reglas de aislamiento:
- Una agencia **nunca** ve clientes, propuestas ni precios de otra agencia.
- El armador **no** ve los clientes de una agencia más allá de los datos necesarios para operar la reserva (titular, pasajeros, extras, contacto operativo).
- El capitán asignado **no** se muestra ni al cliente ni a la agencia.

---

## 4. Modelo de datos

Base: PostgreSQL en Supabase con RLS. Todas las tablas llevan `id`, `created_at`, `updated_at` y, cuando aplica, `empresa_id`.

| # | Tabla | Campos clave | Novedad v3 |
|---|---|---|---|
| 1 | **empresas** | nombre, tipos[], datos fiscales, branding, stripe_account_id, idioma, contactos_cliente | tipos múltiples, Stripe Connect, contactos |
| 2 | **usuarios** | nombre, email, móvil, idioma | — |
| 3 | **membresias** | usuario_id, empresa_id, puesto, permisos{}, activo | **nueva** (N:M, base freelance) |
| 4 | **documentos_trabajador** | membresia/usuario, tipo, archivo, caduca_el | **nueva** |
| 5 | **dias_libres** | usuario_id, empresa_id, fecha_desde, fecha_hasta | **nueva** |
| 6 | **clientes** | nombre, email, móvil, nacionalidad, documento (cifrado), consentimiento_rgpd, **agencia_propietaria_id**, origen | protección de cliente |
| 7 | **barcos** | empresa_id, nombre, modelo, capacidad, puerto, imágenes, servicios_incluidos | — |
| 8 | **franjas_horarias** | empresa_id/puerto, nombre, hora_inicio, hora_fin | configurables (no fijas en el código) |
| 9 | **tarifas** | barco_id, franja_id, temporada, precio_base | — |
| 10 | **config_armador** | empresa_id, pct_deposito, minutos_tbc, politica_cancelacion_id | TBC configurable |
| 11 | **acuerdos_agencia** | armador_id, agencia_id, barcos[] o flota completa, pct_comision, base_comisionable, conceptos_excluidos[] | comisión por pareja |
| 12 | **disponibilidad** | barco_id, fecha, franja_id, estado (disponible/TBC/reservado/bloqueado), tbc_expira_el, tbc_por | — |
| 13 | **leads** | agencia_id, cliente_id, origen (IG/TikTok/web…), solicitud, temperatura, estado, proxima_accion_el | — |
| 14 | **propuestas** | agencia_id, cliente_id, líneas[], precio, descuento + quién_lo_asume, estado, caduca_el | líneas multi-producto |
| 15 | **conversaciones** / **mensajes** | propuesta_id, canal, contenido, adjuntos | — |
| 16 | **reservas** | propuesta_id, agencia_id (nullable si es directa), titular_id, estado, motivo_cancelacion, cancelado_por | — |
| 17 | **lineas_reserva** | reserva_id, tipo (barco/extra/producto_agencia/tarifa_agencia/tasa_plataforma), referencia_id, empresa_cobradora_id, importe, pct_deposito | **nueva**: base de la página de pago única |
| 18 | **pasajeros** | reserva_id, nombre, documento (cifrado) | — |
| 19 | **pagos** | reserva_id, linea_id, empresa_cobradora_id, tipo (depósito/saldo/extra/tarifa), importe, application_fee, comision_stripe, stripe_ids, método, estado | por cobrador |
| 20 | **reembolsos** | pago_id, importe, motivo, incluye_tasa | **nueva** |
| 21 | **comisiones** | reserva_id, armador_id, agencia_id, base, pct, importe, estado (pendiente/pagada/confirmada), pagada_el | — |
| 22 | **politicas_cancelacion** | empresa_id, tramos (días antes → % reembolso), causas_fuerza_mayor[], texto_cliente | **nueva** |
| 23 | **extras** | empresa_proveedora_id, nombre, descripción, precio, capacidad, barcos/puertos compatibles | ampliada |
| 24 | **productos_agencia** | agencia_id, tipo (villa/pack/servicio), nombre, precio, componentes[], visibilidad = solo_agencia | **nueva** |
| 25 | **asignaciones** | reserva_id, usuario_id, puesto | — |
| 26 | **tareas** | reserva_id, responsable, fecha_limite, estado | — |
| 27 | **cambios_operativos** | reserva_id, descripción, solicitado_por, aprobado_por | — |
| 28 | **incidencias** | reserva_id, descripción, fotos/vídeos, responsable, resolución | — |
| 29 | **propinas** | reserva_id, capitan_id, importe, método, **visible_solo_para = capitán** | — |
| 30 | **metodos_cobro_trabajador** | usuario_id, tipo (PayPal/Revolut/Stripe link…), url | **nueva** (QR de propinas) |
| 31 | **contratos** | empresa_id, versión, documento, firma, fecha | — |
| 32 | **notificaciones** | destinatario, tipo, canal, estado | — |
| 33 | **config_plataforma** | tasa_reserva (20 €), pct_comision_extras, quién_asume_stripe por defecto | **nueva** |
| 34 | **registro_auditoria** | usuario, acción, entidad, antes/después | **nueva** (dinero y permisos) |

Notas:
- **Ningún importe ni porcentaje va fijo en el código.** Los 20 €, el % de extras, los depósitos, las comisiones y las franjas horarias se leen de configuración.
- **Franjas iniciales:**
  - San Antonio: Morning 10:00–13:30 · Afternoon 14:00–17:30 · Sunset 18:00–21:30 · Full Day 10:00–17:00 · Full Day 14:00–21:00.
  - Ibiza ciudad (otros proveedores): ruta de 8 h a Formentera.
- **Flota inicial del piloto (armador Marc):** Bitpi, Thunder, Sole, Scan F35, Saxdor Blue, Saxdor GTS, FIM, De Antonio.

---

## 5. Flujo de reserva extremo a extremo

### 5.1 Estados
```
LEAD → PROPUESTA (borrador → enviada → aceptada | perdida | caducada)
     → TBC (temporizador del armador)
     → PENDIENTE DE PAGO
     → CONFIRMADA (depósito pagado)
     → EN CURSO (check-in con QR)
     → COMPLETADA (saldo cobrado)
     → CERRADA (comisión liquidada)
  ↘ CANCELADA (cliente | armador | fuerza mayor)
```

### 5.2 Pasos
1. **Lead.** Entra desde la landing de la agencia (formulario → webhook) o se crea a mano. Se responde al instante con un email automático en inglés.
2. **Propuesta.** La agencia elige fecha y franja. Solo ve los barcos de sus acuerdos que estén disponibles. Añade extras, productos propios y su tarifa. El precio del barco lo fija el armador; un descuento o margen indica quién lo asume.
3. **TBC.** Al enviar o aceptar la propuesta se bloquea la franja el tiempo que marque el armador. Si expira, se libera sola y se avisa a la agencia. La prioridad entre TBC la decide el armador.
4. **Pago.** El cliente abre **una única página de pago** (§6.2) y paga los depósitos. Sin depósito pagado no hay confirmación.
5. **Confirmación.** Se envía un email formal con el branding de la agencia: detalles, punto de encuentro, contactos de la agencia (o del armador si es directa), contrato, lista de pasajeros y QR de check-in (con opción wallet).
6. **Pre-viaje.** Recordatorios, lista de pasajeros pendiente, upsell de extras.
7. **Día del charter.** Vista diaria para el equipo. Check-in con QR. Cobro del saldo (link o registro manual de tarjeta/efectivo). Propinas. Incidencias.
8. **Cierre.** Informe de cierre de la salida. Se genera la comisión pendiente. El armador la marca como pagada y la agencia confirma que la ha recibido.

### 5.3 Reglas de disponibilidad
- La disponibilidad es por barco + fecha + franja, nunca un estado global.
- Prevención de doble reserva a nivel de base de datos (restricción única o bloqueo transaccional), no solo en la interfaz.
- Las franjas que se solapan (Full Day vs Morning/Afternoon) se bloquean entre sí.
- Las fechas pasadas quedan bloqueadas.

---

## 6. Pagos

### 6.1 Arquitectura: Stripe Connect
- Cada empresa que cobra (armador, agencia, proveedor de servicios) conecta su **propia cuenta de Stripe** a la plataforma (onboarding de Connect).
- Los cobros se hacen como ***direct charges*** en la cuenta de la empresa que vende cada línea. La plataforma retiene su parte con `application_fee_amount`.
- **La plataforma nunca custodia dinero de terceros.**
- Stripe en **modo prueba** hasta el piloto.
- El tipo de cuenta Connect (Standard o Express) y el flujo exacto deben validarse con la documentación actual de Stripe antes de implementar.

### 6.2 Página de pago única
El cliente ve en una sola pantalla todas las líneas, cada una con su destinatario:

```
Barco Saxdor GTS · Sunset 18:00–21:30 — pagado a [Armador]
   Depósito 30 %                                   300,00 €
Servicio IMA Club — pagado a IMA Club               50,00 €
Tasa de plataforma — Boating Ibiza                  20,00 €
-----------------------------------------------------------
Total hoy                                          370,00 €
Saldo el día del charter (a [Armador])             700,00 €
```

- **Técnicamente son varios cargos** (uno por empresa cobradora). El cliente introduce la tarjeta una sola vez. Opción a validar: PaymentMethod guardado en la plataforma y clonado a cada cuenta conectada.
- Si un cargo falla, la reserva no se confirma y se reintenta o se reembolsa lo ya cobrado.
- La tasa de 20 € se retiene como *application fee* sobre el cargo del armador. En reservas de **producto propio de agencia** sin barco, se retiene sobre el cargo de la agencia.

### 6.3 Fórmulas
```
deposito_barco       = precio_base_barco × pct_deposito_armador
pago_inicial_cliente = deposito_barco + tarifa_agencia (opcional) + extras_prepago + 20 €
saldo_charter        = precio_base_barco − deposito_barco
```

**Ejemplo:** barco de 1.000 €, depósito del 30 %, tarifa de agencia de 50 €, comisión del 20 % solo sobre el barco.

| Concepto | Importe | Destino |
|---|---|---|
| Depósito | 300 € | Armador |
| Tasa de plataforma | 20 € | Boating Ibiza (application fee) |
| Tarifa de agencia | 50 € | Agencia |
| Saldo el día del charter | 700 € | Armador |
| Comisión (liquidación manual) | 200 € | Del armador a la agencia |
| **Neto** | Armador 800 € · Agencia 250 € · Plataforma 20 € | (antes de las comisiones de Stripe) |

### 6.4 Reglas
- Los 20 € se aplican a **todas** las reservas: con agencia, directas del armador y productos propios de agencia.
- Las comisiones de Stripe se registran **siempre aparte** en `pagos.comision_stripe`. Quién las asume queda **configurable** (pendiente de decisión de negocio).
- Hay links de pago independientes para el saldo y para extras añadidos después.
- El cobro manual (efectivo o TPV propio) se registra marcando el método.

---

## 7. Comisiones, liquidaciones y protección de cliente
- La comisión se define en `acuerdos_agencia` para cada pareja armador–agencia: porcentaje (normalmente un 20 %), base comisionable (solo barco, o barco + capitán + combustible + IVA) y conceptos excluidos (por ejemplo, el combustible extra a Es Vedrà o Formentera).
- Se calcula sola al confirmar la reserva y queda **pendiente** hasta su liquidación.
- **Liquidación manual** después del charter: el armador la marca como pagada y la agencia confirma que la ha recibido. Habrá un panel de comisiones pendientes y pagadas por armador y por agencia, con antigüedad.
- **Protección de cliente:** cada cliente tiene una `agencia_propietaria_id`, la agencia que lo trajo primero. Si ese cliente reserva directamente con el armador, la plataforma genera igualmente la comisión para la agencia propietaria. La detección de duplicados se hace por email, móvil y nombre.
- Si una agencia retiene un importe según su política, la retención se registra de acuerdo con las condiciones que se mostraron al cliente.

---

## 8. Cancelaciones
- Cada empresa (armador o agencia) define sus **políticas de cancelación**: tramos de días antes de la salida → % de reembolso, causas de fuerza mayor y texto legal para el cliente.
- El cliente **acepta la política** al pagar; se guarda la versión aceptada.
- **Por defecto**, si cancela el cliente no hay reembolso, salvo fuerza mayor según la política de la empresa.
- **Si cancela el armador:** reembolso íntegro de todas las líneas, incluidos los 20 € (`refund_application_fee = true`) y la tarifa de agencia. La comisión de esa reserva se anula.
- Cada cancelación registra quién cancela, el motivo y los reembolsos generados.

---

## 9. Extras, proveedores de servicios y productos de agencia

### 9.1 Extras
- Los proveedores de servicios (y los armadores) publican extras desde su perfil: menús, comida, bebidas, eFoil, Seabob, DJ, fotógrafo, decoración, etc.
- Cada extra puede limitarse a ciertos barcos o puertos.
- Al cobrarse, el extra paga **comisión a la plataforma** (`config_plataforma.pct_comision_extras`, % por definir) como *application fee* en el cargo del proveedor.
- El proveedor ve los datos mínimos para prestar el servicio: fecha, puerto, nº de personas y nombre del titular.

### 9.2 Productos propios de agencia
- Una agencia puede crear **productos propios**, visibles solo para ella: villas, packs (villa + barco + extras) y otros servicios.
- **IMA Club** lo usará para sus villas y packs. La agencia cobra el producto completo en su cuenta y paga a sus proveedores fuera de la plataforma, o registrándolo como coste.
- Un pack puede incluir un barco de la plataforma: en ese caso se respeta la disponibilidad y el TBC de ese barco.

---

## 10. Operación, trabajadores y propinas
- **Vista diaria** de salidas por empresa: barco, franja, titular, nº de pasajeros, extras, cambios, tareas y pendiente de cobro.
- **Asignación** de capitán y equipo con control de solapes y días libres.
- **Cambios operativos** registrados (por ejemplo, "cambiar cervezas por vino") con quién lo pide y quién lo aprueba.
- **Incidencias** con fotos y vídeos; solo cierran las personas autorizadas.
- **Contacto con el cliente:** el teléfono del capitán nunca se muestra. Si la reserva es de agencia, se muestran los contactos de la agencia; si es directa, los que elija el armador.
- **Propinas:**
  - En efectivo, las registra el capitán y **solo él las ve**.
  - Con tarjeta, se muestra al cliente un **QR o link del método de cobro del propio capitán** (PayPal, Revolut, Stripe Payment Link…). La plataforma no procesa ese dinero.

---

## 11. Notificaciones, privacidad y seguridad
- **Emails transaccionales** (Resend o Postmark) con el branding de la empresa emisora: lead recibido, propuesta, TBC a punto de expirar, confirmación, recordatorios, saldo, cancelación, reembolso y caducidad de documentos.
- **WhatsApp oficial:** fase posterior.
- **Idiomas:** comunicaciones al cliente en inglés; plantillas preparadas para traducirse.
- **Datos sensibles:** documentos de identidad y pasaportes cifrados, en Storage privado, accesibles solo con el permiso correspondiente.
- **RGPD:** consentimiento, política de privacidad, exportación y borrado de datos.
- **Separación de entornos:** pruebas y producción, con Stripe en modo test en pruebas.
- **Auditoría:** se registra todo cambio sobre precios, comisiones, pagos, reembolsos y permisos.

---

## 12. Módulos futuros (fuera del MVP)
- **Bolsa de trabajo para freelance:** perfil profesional del capitán o marinero, ofertas publicadas por las empresas, postulación y contratación directa, un perfil multiempresa con control de solapes y valoraciones. Modelo de ingresos por decidir.
- WhatsApp oficial, sincronización con Google Calendar, firma avanzada.
- Agentes de IA (comercial, conversión, contenido, analista, operaciones, financiero), siempre con revisión humana. Ningún agente puede enviar mensajes, cambiar precios, confirmar reservas ni reembolsar sin autorización.
- App móvil, solo si aporta valor.
- Panel de márgenes y analítica avanzada.

---

## 13. Fases y criterios de aceptación

### Fase 0 — Preparación (noviembre)
- Cuentas de Supabase, Stripe (Connect en modo test), email transaccional, dominio y entornos.
- Modelo de datos definitivo a partir del §4, con políticas RLS.
- Wireframes de las pantallas del §14.

### Fase 1 — Núcleo (diciembre–enero)
- Empresas, membresías, permisos y onboarding de Stripe Connect.
- Barcos, franjas, tarifas, disponibilidad y TBC.
- Clientes, leads y propuestas.
- Reservas con página de pago única, tasa de 20 € y depósitos.

**Criterio de aceptación:** IMA Club crea una propuesta sobre un barco de Marc, el cliente paga en una sola página (depósito al armador + tarifa de agencia + 20 €) en modo test, la reserva pasa a CONFIRMADA y la franja queda reservada sin poder duplicarse.

### Fase 2 — Operación (febrero–marzo)
- Emails de confirmación, contrato, pasajeros y QR.
- Saldo, extras y proveedores de servicios.
- Trabajadores, asignaciones, vista diaria, incidencias y propinas.
- Comisiones y liquidaciones. Políticas de cancelación y reembolsos.
- Productos propios de agencia (villas y packs).

**Criterio de aceptación:** una reserva completa recorre todos los estados hasta CERRADA con datos ficticios; una cancelación por parte del armador reembolsa el 100 % (incluidos los 20 €); un trabajador solo ve el pendiente de cobro.

### Fase 3 — Piloto (abril 2027)
- IMA Club + Marc con reservas reales limitadas. Revisión de permisos, seguridad y errores.

### Fase 4 — Escala
- Más armadores y agencias, agentes de IA, WhatsApp, bolsa de trabajo y analítica.

---

## 14. Pantallas del MVP
1. Login, registro e invitación.
2. Configuración de empresa: datos, branding, Stripe, políticas de cancelación y contactos.
3. Trabajadores: lista, ficha, permisos, documentos y días libres.
4. Barcos: lista y ficha con tarifas y franjas.
5. Calendario de disponibilidad (por barco, fecha y franja).
6. Acuerdos armador–agencia.
7. CRM: clientes y leads.
8. Constructor de propuestas.
9. Página de propuesta y pago para el cliente (pública, móvil primero).
10. Reservas: lista, ficha y estados.
11. Vista diaria de operación.
12. Vista del capitán (móvil): salidas, pendiente de cobro, propinas y QR de propinas.
13. Extras: catálogo del proveedor.
14. Productos de agencia.
15. Comisiones y liquidaciones.
16. Panel de administración de la plataforma (tasas, empresas, auditoría).

---

## 15. Decisiones pendientes (no bloquean la Fase 1)
1. Quién asume las comisiones de Stripe (dejarlo configurable).
2. % de comisión de la plataforma sobre extras.
3. IVA y facturación de las comisiones de agencia, la tasa de 20 € y los productos propios: validar con el gestor tras el alta de Joel como autónomo.
4. Modelo de ingresos de la bolsa de trabajo de freelance.
5. Nombre definitivo de la plataforma (Boating Ibiza es provisional).
6. Datos de los otros proveedores de barcos (incluidos los de Ibiza ciudad–Formentera).

---

## 16. Coste y plazo orientativos (sin cambios respecto a la v2.0)
- MVP interno: 6–10 semanas. Primera versión operativa: máximo 12 semanas.
- Desarrollo del MVP: aproximadamente 8.000–25.000 €. Herramientas: 50–250 €/mes durante el piloto.
- Antes de contratar, convertir este documento en un presupuesto cerrado por entregables (por fases, §13).
