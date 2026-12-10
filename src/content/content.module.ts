import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserWord } from '../review/user-word.entity.js';
import { UsersModule } from '../users/users.module.js';
import { Topic } from './topic.entity.js';
import { TopicsController } from './topics.controller.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';
import { WordsController } from './words.controller.js';
import { WordsService } from './words.service.js';

@Module({
  imports: [UsersModule, TypeOrmModule.forFeature([Topic, Word, UserWord])],
  controllers: [TopicsController, WordsController],
  providers: [TopicsService, WordsService],
  exports: [TopicsService, WordsService],
})
export class ContentModule {}
