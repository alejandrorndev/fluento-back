import { Topic } from '../content/topic.entity.js';
import { Word } from '../content/word.entity.js';
import { User } from '../users/user.entity.js';

/**
 * Entidades de la app. Se listan por clase (no por patrón de archivos) para
 * que la app, la CLI de TypeORM y Jest compartan las mismas clases: cargar
 * `*.entity.ts` por patrón usa un `import()` dinámico que Jest no intercepta.
 */
export const ENTITIES = [User, Topic, Word];
