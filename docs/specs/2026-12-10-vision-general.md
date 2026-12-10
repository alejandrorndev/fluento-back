# Fluento: visión general

Fecha: 2026-12-10

## Qué es

Fluento es una app web gamificada para aprender inglés desde el español. Las explicaciones van en español; los ejemplos y ejercicios, en inglés. Nace como proyecto personal de práctica de desarrollo y debe poder crecer hasta ser un producto con varios usuarios.

## Principios

1. **El juego es código, no IA.** Puntos, niveles, rachas y repaso espaciado son deterministas y se prueban con tests. La IA solo entra donde aporta: corregir texto libre, generar contenido y conversar.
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
| **3. Capa de IA** | API de Claude: corrección de redacción, ejercicios según errores, prueba de ubicación | El contenido se adapta al usuario |
| **4. Diálogos e historias** | Juego de rol con personajes, historias con decisiones | Práctica de conversación escrita |
| **5. Voz** | Listening (síntesis de voz) y pronunciación (reconocimiento de voz) | Práctica de oído y habla |
| **6. Producto** | Registro, login, varios usuarios, despliegue | Otras personas pueden usarla |

Las fases 0 y 1 se especifican juntas en `2026-12-10-fase-0-1-design.md`. Las demás se especifican cuando llegue su turno.

## Perfil del primer usuario

Hispanohablante de nivel intermedio (B1) que quiere inglés para el trabajo en tecnología y para la vida cotidiana. Estudia desde el PC. El diseño debe adaptarse al celular.
