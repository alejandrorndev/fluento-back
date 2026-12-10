import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReviewService } from './review.service.js';
import { UserWord } from './user-word.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([UserWord])],
  providers: [ReviewService],
  exports: [ReviewService],
})
export class ReviewModule {}
