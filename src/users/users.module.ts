import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrentUserPipe } from './current-user.decorator.js';
import { CurrentUserProvider } from './current-user.provider.js';
import { MeController } from './me.controller.js';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [MeController],
  providers: [CurrentUserProvider, CurrentUserPipe, UsersService],
  exports: [CurrentUserProvider, CurrentUserPipe, UsersService],
})
export class UsersModule {}
