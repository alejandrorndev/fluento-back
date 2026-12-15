import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { UserWord } from '../review/user-word.entity.js';
import { UsersModule } from '../users/users.module.js';
import { MyWordsController } from './my-words.controller.js';
import { MyWordsService } from './my-words.service.js';
import { Topic } from './topic.entity.js';
import { TopicsController } from './topics.controller.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';
import { WordsController } from './words.controller.js';
import { WordsService } from './words.service.js';

@Module({
  imports: [
    UsersModule,
    AchievementsModule,
    TypeOrmModule.forFeature([Topic, Word, UserWord]),
  ],
  controllers: [TopicsController, WordsController, MyWordsController],
  providers: [TopicsService, WordsService, MyWordsService],
  exports: [TopicsService, WordsService],
})
export class ContentModule {}
