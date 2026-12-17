import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { gameConfig } from '../common/game.config.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { UserWord } from '../review/user-word.entity.js';
import { User } from '../users/user.entity.js';
import type {
  CreateMyWordDto,
  ListMyWordsQueryDto,
  UpdateMyWordDto,
} from './dto/my-word.dto.js';
import type { CreatedMyWordDto, WordDto, WordPageDto } from './dto/word.dto.js';
import { MyWordsErrors } from './my-words.errors.js';
import {
  applyMyWordInput,
  MY_WORDS_TOPIC,
  type MyWordFields,
} from './my-words.rules.js';
import { Topic } from './topic.entity.js';
import { Word } from './word.entity.js';
import { toWordDto, WordsService } from './words.service.js';

const OWN_TERM_INDEX = 'words_created_by_lower_term_key';

/**
 * Palabras propias (fase 2, corte 7): filas de `words` con `source = 'user'`
 * y `created_by` = el usuario, todas en el tema "Mis palabras". Solo las ve,
 * edita y borra su dueño.
 */
@Injectable()
export class MyWordsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly words: WordsService,
    private readonly achievements: AchievementsService,
  ) {}

  /** Las palabras propias del usuario, paginadas como `/words`. */
  list(user: User, query: ListMyWordsQueryDto): Promise<WordPageDto> {
    return this.words.list(user, query, { onlyMine: true });
  }

  /**
   * Crea una palabra propia. Con la fila del usuario bloqueada, para que el
   * límite y el duplicado se comprueben sin carreras.
   */
  create(user: User, dto: CreateMyWordDto): Promise<CreatedMyWordDto> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockUser(manager, user.id);
      const count = await manager.countBy(Word, {
        source: 'user',
        createdById: user.id,
      });
      if (count >= gameConfig.myWords.max) {
        throw MyWordsErrors.limitReached();
      }
      const fields = this.resolve(
        {
          term: '',
          meaningEs: '',
          partOfSpeech: dto.partOfSpeech,
          cefrLevel: user.cefrLevel,
          exampleEn: null,
          exampleEs: null,
        },
        dto,
      );
      await this.assertTermFree(manager, user.id, fields.term, null);

      const topic = await this.ensureTopic(manager);
      const word = manager.create(Word, {
        ...fields,
        topicId: topic.id,
        source: 'user',
        createdById: user.id,
      });
      await this.save(manager, word, fields.term);
      word.topic = topic;
      const newAchievements = await this.achievements.evaluate(
        manager,
        user.id,
      );
      return { ...toWordDto(word, null, user.cefrLevel), newAchievements };
    });
  }

  /** Edita los campos enviados de una palabra propia del usuario. */
  update(user: User, id: string, dto: UpdateMyWordDto): Promise<WordDto> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockUser(manager, user.id);
      const word = await this.findOwn(manager, user.id, id);
      const fields = this.resolve(word, dto);
      if (fields.term.toLowerCase() !== word.term.toLowerCase()) {
        await this.assertTermFree(manager, user.id, fields.term, word.id);
      }
      Object.assign(word, fields);
      await this.save(manager, word, fields.term);
      const progress = await manager.findOneBy(UserWord, {
        userId: user.id,
        wordId: word.id,
      });
      return toWordDto(word, progress, user.cefrLevel);
    });
  }

  /**
   * Borra una palabra propia con su progreso (`user_words`, en cascada). Los
   * intentos históricos se conservan con `word_id` nulo. Si la palabra está en
   * el plan de la sesión de estudio abierta o en el ejercicio vigente de la
   * partida de Supervivencia abierta (como objetivo o como opción), responde
   * `WORD_IN_USE`.
   */
  remove(user: User, id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockUser(manager, user.id);
      const word = await this.findOwn(manager, user.id, id);
      if (await this.isInUse(manager, user.id, word.id)) {
        throw MyWordsErrors.inUse();
      }
      await manager.delete(Word, { id: word.id });
    });
  }

  private resolve(
    current: MyWordFields,
    input: CreateMyWordDto | UpdateMyWordDto,
  ): MyWordFields {
    const fields = applyMyWordInput(current, input);
    if (!fields) {
      throw MyWordsErrors.exampleWithoutTerm();
    }
    return fields;
  }

  /**
   * Bloquea la fila del usuario: serializa las escrituras de sus palabras
   * propias (límite, duplicados y borrado frente a sesiones y partidas).
   */
  private async lockUser(manager: EntityManager, userId: string) {
    await manager.findOne(User, {
      select: { id: true },
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async findOwn(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<Word> {
    const word = await manager.findOne(Word, {
      where: { id, source: 'user', createdById: userId },
      relations: { topic: true },
    });
    if (!word) {
      throw MyWordsErrors.notFound();
    }
    return word;
  }

  /** `WORD_ALREADY_EXISTS` si el usuario ya tiene `term` (sin mayúsculas). */
  private async assertTermFree(
    manager: EntityManager,
    userId: string,
    term: string,
    exceptId: string | null,
  ): Promise<void> {
    const builder = manager
      .createQueryBuilder(Word, 'word')
      .where("word.source = 'user'")
      .andWhere('word.createdById = :userId', { userId })
      .andWhere('lower(word.term) = lower(:term)', { term });
    if (exceptId) {
      builder.andWhere('word.id <> :exceptId', { exceptId });
    }
    if (await builder.getExists()) {
      throw MyWordsErrors.alreadyExists(term);
    }
  }

  private async save(
    manager: EntityManager,
    word: Word,
    term: string,
  ): Promise<void> {
    try {
      await manager.save(word);
    } catch (error) {
      if (isUniqueViolation(error, OWN_TERM_INDEX)) {
        throw MyWordsErrors.alreadyExists(term);
      }
      throw error;
    }
  }

  /**
   * El tema "Mis palabras". Lo crea la migración `MyWords`; si no está (una
   * base vaciada a mano), se vuelve a crear.
   */
  private async ensureTopic(manager: EntityManager): Promise<Topic> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Topic)
      .values({ ...MY_WORDS_TOPIC })
      .orIgnore()
      .execute();
    return manager.findOneByOrFail(Topic, { slug: MY_WORDS_TOPIC.slug });
  }

  /**
   * `true` si la palabra está en el plan de la sesión de estudio abierta del
   * usuario o en el ejercicio vigente de su partida abierta de Supervivencia,
   * como objetivo o como opción de `choice`.
   */
  private async isInUse(
    manager: EntityManager,
    userId: string,
    wordId: string,
  ): Promise<boolean> {
    const [row] = await manager.query<{ inUse: boolean }[]>(
      `SELECT
         EXISTS (
           SELECT 1 FROM study_sessions
           WHERE user_id = $1 AND status = 'open'
             AND jsonb_path_exists(plan,
               '$[*] ? (@.wordId == $id || @.options[*].wordId == $id)',
               jsonb_build_object('id', $2::text))
         )
         OR EXISTS (
           SELECT 1 FROM survival_runs
           WHERE user_id = $1 AND status = 'open'
             AND current_exercise IS NOT NULL
             AND jsonb_path_exists(current_exercise,
               '$ ? (@.wordId == $id || @.options[*].wordId == $id)',
               jsonb_build_object('id', $2::text))
         ) AS "inUse"`,
      [userId, wordId],
    );
    return row?.inUse ?? false;
  }
}
