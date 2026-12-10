import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrentUserPipe } from './current-user.decorator.js';
import { CurrentUserProvider } from './current-user.provider.js';
import { User } from './user.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [CurrentUserProvider, CurrentUserPipe],
  exports: [CurrentUserProvider, CurrentUserPipe],
})
export class UsersModule {}
