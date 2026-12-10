import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Topic } from './topic.entity.js';
import { TopicsController } from './topics.controller.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';
import { WordsController } from './words.controller.js';
import { WordsService } from './words.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Topic, Word])],
  controllers: [TopicsController, WordsController],
  providers: [TopicsService, WordsService],
  exports: [TopicsService, WordsService],
})
export class ContentModule {}
