# Fluento: visión general

Fecha: 2026-12-10

## Qué es

Fluento es una app web gamificada para aprender inglés desde el español. Las explicaciones van en español; los ejemplos y ejercicios, en inglés. Nace como proyecto personal de práctica de desarrollo y debe poder crecer hasta ser un producto con varios usuarios.

## Principios

1. **El juego es código, no IA.** Puntos, niveles, rachas y repaso espaciado son deterministas y se prueban con tests. La IA solo entra donde aporta: corregir texto libre, generar contenido y conversar en modo libre. Todo lo demás, incluidos los diálogos e historias guionados, funciona sin ella; por eso la IA es la última fase.
2. **Cortes verticales.** Cada funcionalidad se construye de punta a punta (migración → backend → frontend) antes de empezar la siguiente.
3. **Preparado para varios usuarios desde el inicio.** Todo dato de progreso lleva usuario, aunque al principio exista uno solo.
4. **El contenido se separa del progreso.** Las palabras son de todos; el estado de repaso es de cada usuario.
5. **Cada fase deja algo usable** y tiene su propio ciclo de spec → plan → implementación.

## Stack

| Capa | Tecnología |
|---|---|
| Backend | NestJS (TypeScript), TypeORM, PostgreSQL 17 |
| Migraciones | TypeORM, versionadas en el repositorio; `synchronize` desactivado |
| Frontend | React, Vite, TypeScript, Tailwind CSS, TanStack Query, React Router |
| Pruebas y lint | Jest y ESLint en ambos repositorios (Testing Library en el front) |
| Entorno local | PostgreSQL 16 existente en Docker (puerto 5440); Node 24; pnpm |

## Repositorios

| Repositorio | Contenido |
|---|---|
| `fluento-back` | API, migraciones, contenido precargado y **todos los specs** (`docs/specs/`) |
| `fluento-front` | Aplicación web |

El contrato entre ambos es la especificación OpenAPI que publica el back. El front genera sus tipos a partir de ella.

## Fases

| Fase | Qué se construye | Resultado |
|---|---|---|
| **0. Cimientos** | Ambos repos, base de datos local, migraciones, pruebas, usuario fijo | La app levanta y guarda datos |
| **1. Núcleo de aprendizaje** | Vocabulario con repaso espaciado, puntos, niveles, racha y panel | Se puede estudiar a diario |
| **2. Más asignaturas sin IA** | Gramática, Supervivencia (5 vidas), desbloqueos, logros, palabras propias | Se siente como un juego |
| **3. Diálogos e historias** | Diálogos guionados con personajes (3 opciones por turno) e historias con decisiones, todo en JSON y sin IA | Práctica de conversación escrita y de lectura |
| **4. Voz** | Listening (síntesis de voz del navegador) y pronunciación (reconocimiento de voz del navegador) | Práctica de oído y habla |
| **5. Usuarios** | Varios usuarios con registro opcional: se entra como invitado con nombre y código de recuperación, y se puede crear una cuenta con correo y contraseña sin perder el progreso | Cada persona tiene su propio progreso |
| **6. Despliegue** | Vercel (front), Render (back) y Neon (PostgreSQL), restablecer la contraseña por correo y CI | Otras personas pueden usarla desde internet |
| **7. Capa de IA** | API de Claude: corrección de redacción, ejercicios según errores, prueba de ubicación, **modo libre** en los diálogos y generación de historias | El contenido se adapta al usuario |

Las fases 0 y 1 se especifican juntas en `2026-12-10-fase-0-1-design.md`; la fase 2, en `2026-12-10-fase-2-design.md`; la fase 3, en `2026-12-15-fase-3-design.md`; la fase 4, en `2026-12-15-fase-4-design.md`; la fase 5, en `2026-12-15-fase-5-design.md`. Las demás se especifican cuando llegue su turno.

**Estado (2026-12-15):** las fases 0 a 5 están hechas. La siguiente es la **6, Despliegue**, que incluye restablecer la contraseña por correo; después viene la **7, Capa de IA**. Al desplegar hay que fijar `TRUST_PROXY_HOPS` y no configurar `DEFAULT_USER_ID`: con `NODE_ENV=production` la app no arranca si lo tiene.

> **Cambio de orden (2026-12-15).** La IA pasa al final. Antes, la fase 3 era la capa de IA y los diálogos dependían de ella. Ahora los diálogos e historias van primero y son **guionados**: el contenido está escrito en JSON, como la gramática, y el usuario elige entre opciones. La fase de IA (hoy la 7) agrega sobre las mismas pantallas el modo libre (conversar sin opciones) y la generación de historias. Detalle en `2026-12-15-fase-3-design.md`.

> **Cambio de orden (2026-12-15).** La antigua fase 5 (Producto: registro, login, varios usuarios y despliegue) se divide en dos. La **fase 5, Usuarios**, trae varios usuarios con registro opcional: invitado con nombre y código de recuperación, y cuenta con correo y contraseña. La **fase 6, Despliegue**, publica la app en Vercel, Render y Neon, agrega restablecer la contraseña por correo y CI. La **capa de IA pasa a ser la fase 7**. En el despliegue hay que lograr que la cookie de sesión (`SameSite=Lax`) llegue al back, sirviendo la API bajo el mismo sitio que el front. Detalle en `2026-12-15-fase-5-design.md`.

## Perfil del primer usuario

Hispanohablante de nivel intermedio (B1) que quiere inglés para el trabajo en tecnología y para la vida cotidiana. Estudia desde el PC. El diseño debe adaptarse al celular.
