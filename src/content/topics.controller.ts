import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { TopicDto } from './dto/topic.dto.js';
import { TopicsService } from './topics.service.js';

@ApiTags('content')
@Controller('topics')
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get()
  @ApiOperation({
    summary: 'Temas con su cantidad de palabras y las ya empezadas',
  })
  @ApiOkResponse({ type: [TopicDto] })
  list(@CurrentUser() user: User): Promise<TopicDto[]> {
    return this.topicsService.list(user.id);
  }
}
