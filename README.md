# Capacitaciones · D.G.I.I. – Policía de Tucumán

Plan Anual de Capacitación, cartelera pública de cursos, inscripción del personal y notificaciones.
Mismo stack que Expedientes: **Next.js 15 en Vercel + Supabase** (Auth con legajo, PostgreSQL), con tema oscuro/claro y escudo oficial.

## Módulos
| Ruta | Quién | Qué hace |
|---|---|---|
| `/` | Público | Cartelera de próximos cursos (obligatorios y voluntarios), filtros, lugares libres, cierre de inscripción |
| `/calendario` | Público | Calendario mensual automático: días de cursada y último día de inscripción |
| `/curso/[id]` | Público | Detalle, inscripción a voluntarios con legajo + DNI, texto de difusión para WhatsApp |
| `/mis-cursos` | Público | Cada efectivo consulta sus inscripciones con legajo + DNI |
| `/carga/[token]` | Link + acreditación | La Escuela, Instituto o Unidad Especial se acredita (legajo + DNI) o ingresa con su usuario y carga sus cursos (un formulario por curso) |
| `/gestion` | Usuarios | Bandeja D.G.I.I. (aprobar, observar, rechazar, publicar) o inicio de la escuela |
| `/gestion/nueva` · `/gestion/propuestas` | Escuelas, unidades, D.G.I.I. | Ficha única por pasos con validaciones; recibidos de unidades; links de carga |
| `/gestion/curso/[id]` | Escuela del curso, D.G.I.I. | Ficha, decisión, inscriptos y cupo, designación (promoción / dependencia / búsqueda), notas, notificaciones, acta PDF |
| `/gestion/plan` | Escuelas, D.G.I.I. | Cronograma anual, resumen por escuela, temas repetidos, exportación a Excel (CSV) |
| `/gestion/personal` | Dependencias | Aval de autoinscripciones y designación de su propio personal |
| `/gestion/config` | D.G.I.I., admin | Dependencias, base de personal (pegar desde Excel o CSV), usuarios, auditoría |

## Puesta en marcha
1. **GitHub:** crear el repo `CAPACITACIONES_DGII` y subir esta carpeta (o pedirle a Claude que la suba).
2. **Supabase:** proyecto nuevo → *SQL Editor* → pegar y ejecutar `supabase/INSTALAR_TODO.sql` (se puede correr dos veces sin romper nada).
   En un proyecto que ya estaba instalado, correr solo `supabase/migrations/0003_links_carga_2027.sql` y `0004_circuito_jerarquico_links.sql` (Links de Carga 2027 y circuito jerárquico).
3. **Vercel:** *Add New Project* → el repo → **Root Directory: `web`** → *Environment Variables* (ver `web/.env.example`):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API)
   - `NEXT_PUBLIC_DOMINIO_LOGIN=capacitaciones.policia.tuc`
   - `NEXT_PUBLIC_URL_BASE=https://<la-url-de-vercel>` (para los links de carga y de cursos)
   - `INSTALACION_CLAVE=<una clave>` (para crear el primer administrador)
   - Opcional: `RESEND_API_KEY` y `EMAIL_REMITENTE` para email automático (sin esto, el sistema abre el correo de cada usuario)
4. Entrar a `https://<la-url>/instalar`, poner la `INSTALACION_CLAVE` y crear el administrador. Después ingresar por `/login` con el legajo.
5. En **Configuración**: cargar WhatsApp y email de las dependencias, subir la base de personal (al menos legajo y DNI) y crear los usuarios de cada escuela, unidad y dependencia.

## Circuitos
**Curso:** Borrador → (Recibido por la escuela, si vino por link) → Enviado a D.G.I.I. → Aprobado / Observado / Rechazado → Publicado en cartelera → En curso → Finalizado.

**Inscripción:**
- *Voluntario*: el efectivo se inscribe en la cartelera con legajo + DNI → su jefe avala en «Mi personal» → la escuela confirma según el cupo (si no hay lugar, lista de espera).
- *Obligatorio*: la escuela o D.G.I.I. designa por promoción, por dependencia o por búsqueda; la dependencia también puede designar a su personal.
- *Resultado*: nota de 1 a 10, aprueba con 6; menos de 6 o ausente es aplazo (recuperatorio).

**Links de Carga (Plan Anual · Etapa 1):** en *Propuestas → Links de carga* se genera un link único con ciclo (2027), fecha límite y encargado/referente, y se copia el mensaje listo para WhatsApp (enlace, instrucciones y fecha límite). La emisión es jerárquica:
- **D.G.I.I. → Escuelas e Institutos** (solo ellos). Lo que cargan llega directo a D.G.I.I.
- **Escuela emisora → Unidades Especiales.** Las Unidades no reciben links de la D.G.I.I. Emiten: **E.S.P.** (siempre para Oficiales), **E.Sy.A.** (siempre para Suboficiales y Agentes), **C.I.T.T.U.** y **Pollitos Azules** (eligen Oficiales, Suboficiales o Ambos). Se reconocen por sigla (`lib/catalogos.ts → ESCUELAS_EMISORAS`).
- Lo que carga una Unidad queda en **Recibido por la escuela** en la bandeja de la escuela emisora, que lo **avala y eleva a D.G.I.I.**, lo corrige o lo devuelve con una observación. Si la Unidad lo corrige, vuelve a su escuela, no salta a D.G.I.I.
- El público del link limita los destinatarios del curso (Oficiales / Suboficiales y Agentes / sin límite).
- El link se cierra solo al vencer; se puede cerrar a mano (con motivo), prorrogar o reabrir.
- Trazabilidad por link: emisora, público, cursos cargados y su estado, usuarios acreditados, aperturas y envíos del mensaje (vista `v_links_carga`).

**Acreditación en el link (`/carga/[token]`):**
- *Soy nuevo / Acreditarme* (3 pasos cortos): legajo + DNI, jerarquía + apellido + nombre, WhatsApp + email + contraseña. **No hace falta estar cargado antes en «personal»**: si legajo + DNI ya existen se autocompletan los datos; si no existen, la persona queda dada de alta en «personal» (vinculada a la dependencia del link) y en «perfiles», y la auditoría registra `link de carga · alta autogestionada`. Solo se exige link vigente y que el legajo no tenga ya usuario; si el legajo existe en «personal» con otro DNI se frena (y cuenta como intento fallido).
- *Ya tengo usuario*: ingreso con legajo y contraseña; solo carga quien pertenece a la dependencia del link.
- El rol de la cuenta depende del link: Escuela/Instituto → **Escuela**; Unidad Especial → **Unidad**. La D.G.I.I. puede cambiarlo en Configuración → Usuarios. Máximo de 5 usuarios acreditados por link y bloqueo temporal tras varios intentos fallidos.

**Carga guiada del curso (`FormCurso`):** 8 pantallas cortas (curso, organización, destinatarios, fechas y horas, horario y lugar, docentes, contenidos, complementos) con barra «Paso X de 8», tarjetas de elección rápida, ayuda y ejemplo por campo, y «Siguiente» bloqueado hasta completar lo mínimo. Alertas en vivo (carga diaria sobre el máximo, menos de 15 hs, tema parecido o instructor superpuesto). El avance se guarda solo en el navegador (localStorage, nunca contraseñas ni DNI) y se ofrece recuperarlo. La pantalla final es una **ficha oficial** con comprobante descargable (HTML imprimible) y botón de WhatsApp; el día de cursada se guarda dentro del campo horario (`08:00 a 12:00 · Lun, Mar`).

## Validaciones de la ficha
- Datos obligatorios por paso.
- **Carga imposible:** más de 10 hs por día hábil (14 por día corrido en internado) no se puede enviar.
- Aviso si tiene menos de 15 hs (reglamento); la inscripción debe cerrar antes del inicio; promociones anteriores al ciclo.
- Aviso de **temas repetidos** entre escuelas y de **instructores con fechas superpuestas**.

## Seguridad
- Todas las lecturas y escrituras pasan por el servidor con `SUPABASE_SERVICE_ROLE_KEY`, que controla los permisos por rol. RLS está activa en todas las tablas: la clave pública no lee datos.
- La autoinscripción valida legajo + DNI contra la base de personal en actividad.
- Toda acción queda en la auditoría (con entidad, id y datos estructurados). Los links registran alta, cierre, reapertura, envío, cada apertura del link, cada curso cargado y los intentos con links vencidos o inexistentes; el token nunca se guarda completo en la auditoría.
- El servidor se niega a arrancar consultas si falta `SUPABASE_SERVICE_ROLE_KEY` o si se pegó la clave pública en su lugar.

## Estructura
```
supabase/INSTALAR_TODO.sql   esquema completo (= migrations/0001)
web/app/(publico)/           cartelera, calendario, curso, mis-cursos, carga por link
web/app/gestion/             bandeja, propuestas, curso, plan, personal, config
web/components/FormCurso.tsx asistente guiado de 8 pasos + ficha final
web/components/AccesoLink.tsx acreditación guiada en 3 pasos
web/lib/                     catálogos, validaciones, mensajes, PDF, datos
```

Autor: Oficial Auxiliar Ponce Sergio E. · I.E.S.P. – Policía de Tucumán
