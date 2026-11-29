## Boating Ibiza / IMA Club — Resumen maestro de desarrollo

Versión: 2.0

Fecha: 23 de octubre de 2026

Propietario del proyecto: Joel Cevallos Macias

Estado: Lógica funcional afinada; preparado para iniciar el desarrollo de la primera versión de IMA Club.

## 1. Visión del proyecto

Crear una plataforma SaaS para empresas náuticas, agencias y armadores que centralice clientes, barcos, disponibilidad, propuestas, conversaciones, reservas, pagos, contratos y operación del día del charter.

IMA Club será la agencia principal y propietaria del sistema. La plataforma podrá crecer después para otras agencias y empresas de barcos, pero la versión completa se diseñará primero como el cerebro comercial, operativo, financiero y estratégico de IMA Club.

La primera versión real debe ser sencilla, segura y operativa. No se intentará construir todo a la vez.

## 2. Usuarios y permisos

## Administrador de la plataforma

- Gestiona empresas, usuarios, configuraciones, comisiones y permisos.

- Puede ver y auditar toda la información autorizada.

## Agencia

- Gestiona clientes, leads, propuestas y reservas propias.

- Solo ve barcos y disponibilidad que el armador le haya aceptado.

- Puede marcar una opción/TBC.

- Puede comunicarse con el cliente desde el canal vinculado a la propuesta.

- No ve datos de otras agencias ni datos internos del armador.

## Armador

- Decide con qué agencias colaborar.

- Puede dar acceso a toda la flota o únicamente a barcos concretos.

- Gestiona barcos, precios, condiciones, comisiones, contratos, disponibilidad y personal.

- Puede asignar capitanes y trabajadores.

## Coordinador o trabajador autorizado

- Ve las reservas y tareas que necesita para trabajar.


- Puede consultar extras, pasajeros, saldo pendiente y cambios operativos.

- Puede añadir incidencias, fotos y vídeos.

- Solo las personas autorizadas pueden resolver o cerrar incidencias.

## Capitán

- Ve sus salidas asignadas y el barco que debe llevar.

- Puede registrar el cobro del saldo y la propina de cada salida.

- Sus estadísticas y propinas son privadas para él.

- El capitán asignado no se muestra al cliente ni a la agencia.

## Cliente titular

- Recibe propuestas, mensajes, confirmaciones, enlaces de pago y contrato.

- Completa la lista de pasajeros.

- Recibe un QR para el check-in y puede añadirlo a su wallet.

- Solo el titular de la reserva puede solicitar cambios sensibles.

## 3. Base de datos: dónde se almacenará todo

Para la primera versión real se recomienda PostgreSQL gestionado con Supabase. Es una base de datos profesional, escalable y adecuada para una persona sin conocimientos técnicos porque incluye panel visual, autenticación, almacenamiento de archivos y reglas de seguridad.

## Tablas principales

- 1. Empresas: agencias, armadores y proveedores.

- 2. Usuarios: personas, rol, empresa y permisos.

- 3. Clientes: nombre, móvil, email, nacionalidad, DNI/pasaporte y consentimiento.

- 4. Barcos: nombre, empresa propietaria, capacidad, precios, servicios e imágenes.

- 5. Accesos a barcos: qué agencia puede ver cada barco.

- 6. Disponibilidad: barco, fecha, franja y estado: disponible, reservado, TBC o bloqueado.

- 7. Leads: origen, cliente, solicitud, estado y próxima acción.

- 8. Propuestas: cliente, barco, fecha, horario, precio, extras, comisión, descuento y estado.

- 9. Conversaciones: canal, propuesta, cliente, mensajes y archivos.

- 10. Reservas: propuesta convertida, titular, barco, fecha, horario, estado y responsable.

- 11. Pasajeros: nombre, apellido y documento/pasaporte.

- 12. Pagos: depósito, saldo, extras, método, importe y estado.

- 13. Comisiones: agencia, armador, porcentaje acordado, base comisionable y resultado. No incluye una comisión porcentual propia de la plataforma.

- 14. Contratos: documento, empresa, versión, firma y fecha.

- 15. Servicios y extras: DJ, equipo, decoración, catering, bebidas y combustible.

- 16. Tareas operativas: responsable, reserva, fecha límite y estado.


- 17. Incidencias: reserva, descripción, fotos, vídeos, responsable y resolución.

- 18. Propinas y cierres: salida, capitán, importe y visibilidad privada.

- 19. Notificaciones: destinatario, tipo, estado y fecha.

## Datos sensibles

Los documentos de identidad y pasaportes deben almacenarse cifrados o protegidos con reglas estrictas. Solo podrán verlos los usuarios que realmente los necesiten para la operación. La aplicación deberá incorporar consentimiento, política de privacidad, exportación y eliminación de datos conforme al RGPD.

## 4. Funcionalidades de la primera versión real (MVP)

## A. Acceso y empresas

- Registro e inicio de sesión.

- Creación de empresa y usuarios.

- Roles y permisos básicos.

- Invitación de armadores, agencias y trabajadores.

## B. Clientes y CRM

- Crear y editar ficha de cliente.

- Buscar por nombre, móvil o email.

- Ver propuestas, reservas, pagos y conversaciones relacionadas.

- Evitar duplicados.

## C. Barcos y disponibilidad

- Los ocho barcos iniciales de Marc: Bitpi, Thunder, Sole, Scan F35, Saxdor Blue, Saxdor GTS, FIM y De Antonio.

- Acceso por flota completa o por barco.

- Disponibilidad por barco, fecha y horario; nunca un estado global.

- Horarios:

- 10:00–13:30 Morning

- 14:00–17:30 Afternoon

- 18:00–21:30 Sunset

- 14:00–21:00 Full Day

- 10:00–17:00 Full Day

- Bloqueo de fechas anteriores.

- Prevención de doble reserva.

- TBC con expiración máxima de 30 minutos y prioridad decidida por el armador.

## D. Propuestas y canal de contacto


- Crear propuesta desde un cliente existente.

- Mostrar únicamente barcos disponibles.

- Añadir precio, comisión, descuento, extras, ruta y condiciones.

- Canal de conversación vinculado a cada propuesta.

- Historial de mensajes y seguimiento.

- Convertir propuesta en reserva conservando todos los datos.

## E. Reservas y confirmaciones

- Crear reserva manual o desde propuesta.

- Confirmación con branding de la agencia.

- Contrato digital de la empresa.

- Lista de pasajeros.

- QR de check-in y opción wallet.

- Envío de confirmación por email.

## F. Pagos

- Stripe en modo prueba al principio.

- Depósito obligatorio configurable por armador: 20 %, 30 %, 40 %, 50 % o cualquier otro porcentaje que decida.

- El cliente no podrá confirmar la reserva sin pagar el depósito exigido.

- La plataforma añadirá una tarifa fija de 20 € por reserva.

- No se cobrará el 4 % ni ninguna otra comisión porcentual adicional de plataforma.

- La tarifa de 20 € se mostrará claramente al cliente como tarifa de gestión/plataforma IMA Club.

- El porcentaje de depósito se aplicará sobre el precio base de la reserva; los 20 € se añadirán después.

- Fórmula: importe inicial del cliente = (precio base × porcentaje de depósito) + 20 €.

- El saldo restante del charter será: precio base depósito del armador, sin descontar los 20 € de plataforma.

- Los 20 € se registrarán como ingreso de IMA Club y quedarán separados del dinero correspondiente al armador.

- Enlace de pago para depósito, saldo o extras.

- Registro manual de tarjeta o efectivo.

- Saldo pagable el día del charter.

- Comisión de agencia configurable por empresa y base comisionable.

Ejemplo: en una reserva de 1.000 € con depósito del 30 %, el cliente pagará 320 € inicialmente: 300 € de depósito más 20 € de tarifa IMA Club. El saldo del charter será de 700 €.

## G. Operación

- Asignación de capitán y trabajadores.

- Vista diaria de salidas.


- Extras y tareas visibles para el equipo.

- Registro de cambios: por ejemplo, sustituir cervezas por vino.

- Incidencias con fotos y vídeos.

- Cobro de saldo y propina asociada a la salida.

## 5. Reglas comerciales confirmadas

- El precio de venta lo fija el armador.

- La agencia puede añadir margen o descuento si lo acuerda con el armador.

- El descuento debe indicar quién lo asume.

- Algunas comisiones se calculan sobre barco, capitán, combustible e IVA; otras solo sobre el barco.

- El combustible adicional de rutas como Es Vedrà o Formentera puede quedar fuera de comisión.

- La plataforma cobrará únicamente 20 € fijos por reserva como tarifa de gestión.

- Los gastos de Stripe deberán registrarse por separado para conocer el margen real de IMA Club.

- Si una agencia no devuelve un importe según su propia política, la plataforma podrá registrar la retención correspondiente, siempre de acuerdo con las condiciones mostradas al cliente.

## 6. IMA Club como cerebro del negocio

La versión avanzada de IMA Club no será solo un gestor de reservas. Centralizará la información necesaria para captar, convertir, operar y hacer crecer el negocio.

## Centro comercial

- CRM completo de clientes y leads.

- Historial de conversaciones, propuestas y reservas.

- Seguimiento de clientes que no han respondido.

- Clasificación de leads por temperatura y probabilidad de conversión.

- Recomendación automática de barcos según fecha, personas, presupuesto y experiencia.

- Control de descuentos, márgenes y aprobaciones.

- Seguimiento de clientes repetidores y referidos.

## Centro de contenido y marketing

- Biblioteca central de fotos, vídeos, tarifas, rutas y textos.

- Calendario editorial para Instagram, TikTok y web.

- Guiones, captions, stories y campañas multilingües.

- Organización de contenidos por barco, experiencia, temporada y público.

- Medición del origen de cada lead y conversión por canal.

## Centro financiero y de rentabilidad

- Ingresos por reserva.


- Depósitos y saldos pendientes.

- Tarifa fija de 20 € de IMA Club.

- Comisiones de agencia y armador.

- Extras y gastos de Stripe.

- Margen neto por barco, armador, ruta, cliente y canal.

- Previsiones de facturación y cobros pendientes.

## Centro operativo

- Salidas del día y preparación.

- Capitanes, trabajadores, tareas e incidencias.

- Extras y necesidades especiales.

- Control de cambios solicitados por el cliente.

- Informe de cierre de cada salida.

## 6 bis. Agentes de inteligencia artificial para IMA Club

Los agentes de IA funcionarán inicialmente como asistentes con revisión humana. No podrán enviar mensajes, cambiar precios, confirmar reservas ni realizar reembolsos sin autorización.

## Agente comercial

- Responde y redacta mensajes para leads.

- Recomienda barcos disponibles.

- Prepara propuestas.

- Detecta objeciones.

- Sugiere alternativas y seguimientos.

- Trabaja en español, inglés, francés e italiano.

## Agente de conversión

- Puntúa cada lead.

- Prioriza qué clientes atender primero.

- Detecta conversaciones enfriadas.

- Propone el siguiente mensaje.

- Mide qué respuestas y ofertas convierten mejor.

## Agente de contenido

- Genera ideas para TikTok e Instagram.

- Escribe guiones, captions y campañas.

- Crea versiones juveniles, premium y luxury.

- Utiliza la información aprobada de IMA Club, sus barcos y experiencias.


## Agente analista

- Analiza ventas, márgenes y conversiones.

- Compara barcos, proveedores y canales.

- Detecta meses y horarios de mayor demanda.

- Explica por qué se pierden propuestas.

- Responde preguntas de negocio usando los datos de la plataforma.

## Agente de operaciones

- Resume las salidas del día.

- Detecta pagos, tareas o documentos pendientes.

- Prepara instrucciones para el equipo.

- Resume incidencias y cierres.

## Agente financiero

- Comprueba depósitos, saldos y extras.

- Calcula ingresos, comisiones y márgenes.

- Separa los 20 € de IMA Club del dinero del armador.

- Genera informes periódicos.

## Automatización futura

- WhatsApp oficial.

- Emails automáticos.

- Publicación y programación de contenido.

- Alertas inteligentes.

- Predicción de demanda.

- Recomendaciones de precios.

- Recuperación automática de leads perdidos.

## 7. Arquitectura técnica recomendada

- Interfaz: aplicación web responsive con Next.js.

- Base de datos y usuarios: Supabase/PostgreSQL.

- Archivos: Supabase Storage con permisos privados.

- Pagos: Stripe Checkout y webhooks.

- Email: proveedor transaccional como Resend o Postmark.

- Mensajería inicial: canal interno de la plataforma; WhatsApp se conectará después mediante proveedor oficial.

- QR: generación dentro de la aplicación.


- Firma: proveedor externo elegido durante la fase de contratos.

- Publicación: entorno de pruebas y entorno de producción separados.

La demo actual sirve para validar navegación y lógica. No debe utilizarse aún como base de datos de producción ni para guardar documentos reales.

## 8. Orden de desarrollo

## Fase 0 — Preparación

- Confirmar nombre, marca y dominio.

- Definir reglas de privacidad y usuarios.

- Crear cuenta de Supabase, Stripe y correo.

- Preparar el modelo de datos.

## Fase 1 — Núcleo operativo de IMA Club

- Usuarios, empresas y permisos.

- Clientes.

- Barcos y disponibilidad.

- Propuestas.

- Reservas.

- Pagos de prueba y tarifa fija de 20 €.

## Fase 2 — Operación

- Conversaciones vinculadas.

- Contratos y pasajeros.

- QR y confirmaciones por email.

- Tareas, capitanes, incidencias y propinas.

- Primer copiloto comercial de IMA Club.

- Primer agente analista con informes básicos.

## Fase 3 — Piloto controlado

- IMA Club y un armador.

- Datos ficticios primero.

- Después, un grupo reducido de reservas reales.

- Revisión de permisos, seguridad y errores.

## Fase 4 — Inteligencia y escala

- Agente comercial y de conversión.

- Agente analista.


- Agente inicial de contenido.

- Panel de márgenes y rendimiento.

- WhatsApp oficial.

- Google Calendar u otros calendarios.

- Más armadores y proveedores.

- Aplicación móvil si realmente aporta valor.

- Automatizaciones y analítica.

## 9. Tiempo aproximado y límite de tres meses

Con un desarrollador full-stack con experiencia y decisiones rápidas:

- Prototipo navegable: ya existe.

- MVP interno funcional: 6–10 semanas.

- Primera versión funcional de IMA Club: máximo 12 semanas.

- Versión robusta con pagos, contratos, QR, permisos y operación: 4–6 meses.

- Producto SaaS preparado para varias empresas e integraciones: 6–12 meses.

El objetivo de tres meses será un núcleo operativo funcional para IMA Club, con el primer copiloto comercial y el primer agente analista. El SaaS completo multiempresa y los agentes más avanzados quedarán para la siguiente fase.

Si el desarrollo lo realiza una persona sin programar, el tiempo será mayor. La opción más realista es que Joel dirija el producto y las decisiones, mientras un desarrollador construye la base técnica.

## 10. Coste orientativo

- Herramientas y servicios iniciales: aproximadamente 50–250 € al mes durante el piloto.

- Desarrollo de un MVP profesional: aproximadamente 8.000–25.000 €, según alcance y equipo.

- Producto SaaS más completo: aproximadamente 25.000–70.000 € o más.

Son rangos orientativos; antes de contratar habrá que convertir este documento en un presupuesto cerrado por entregables.

## 11. Primera decisión para empezar

El siguiente paso no es añadir más pantallas a la demo. Es convertir este resumen en:

- 1. Modelo de datos definitivo.

- 2. Lista de pantallas del MVP.

- 3. Matriz de permisos.

- 4. Flujo de propuesta a reserva.

- 5. Presupuesto y plan de trabajo.


La prioridad será construir primero una versión pequeña pero realmente utilizable, y añadir después WhatsApp, firma avanzada, más proveedores y automatizaciones.
