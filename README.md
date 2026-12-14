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
| `/carga/[token]` | Público con link | Unidad Especial u organismo externo carga sus cursos (un formulario por curso) |
| `/gestion` | Usuarios | Bandeja D.G.I.I. (aprobar, observar, rechazar, publicar) o inicio de la escuela |
| `/gestion/nueva` · `/gestion/propuestas` | Escuelas, unidades, D.G.I.I. | Ficha única por pasos con validaciones; recibidos de unidades; links de carga |
| `/gestion/curso/[id]` | Escuela del curso, D.G.I.I. | Ficha, decisión, inscriptos y cupo, designación (promoción / dependencia / búsqueda), notas, notificaciones, acta PDF |
| `/gestion/plan` | Escuelas, D.G.I.I. | Cronograma anual, resumen por escuela, temas repetidos, exportación a Excel (CSV) |
| `/gestion/personal` | Dependencias | Aval de autoinscripciones y designación de su propio personal |
| `/gestion/config` | D.G.I.I., admin | Dependencias, base de personal (pegar desde Excel o CSV), usuarios, auditoría |

## Puesta en marcha
1. **GitHub:** crear el repo `CAPACITACIONES_DGII` y subir esta carpeta (o pedirle a Claude que la suba).
2. **Supabase:** proyecto nuevo → *SQL Editor* → pegar y ejecutar `supabase/INSTALAR_TODO.sql` (se puede correr dos veces sin romper nada).
   En un proyecto que ya estaba instalado, correr solo `supabase/migrations/0003_links_carga_2027.sql` (Links de Carga 2027).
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

**Links de Carga (Plan Anual · Etapa 1):** en *Propuestas → Links de carga* la D.G.I.I. genera un link único por Escuela, Instituto o Unidad Especial con ciclo (2027), fecha límite y encargado/referente, y copia el mensaje listo para WhatsApp (enlace, instrucciones y fecha límite).
- Escuelas e Institutos cargan directo a D.G.I.I.; las Unidades pasan por la escuela elegida (estado *Recibido*) o directo a D.G.I.I.
- El link se cierra solo al vencer; se puede cerrar a mano (con motivo), prorrogar o reabrir.
- Trazabilidad por link: cursos cargados y su estado, aperturas, última carga y envíos del mensaje (vista `v_links_carga`).
- Una escuela puede generar links solo para unidades u organismos cuyos cursos revisa.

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
web/components/FormCurso.tsx asistente de 6 pasos
web/lib/                     catálogos, validaciones, mensajes, PDF, datos
```

Autor: Oficial Auxiliar Ponce Sergio E. · I.E.S.P. – Policía de Tucumán
