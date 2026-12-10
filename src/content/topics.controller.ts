import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TopicDto } from './dto/topic.dto.js';
import { TopicsService } from './topics.service.js';

@ApiTags('content')
@Controller('topics')
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get()
  @ApiOperation({ summary: 'Temas con su cantidad de palabras' })
  @ApiOkResponse({ type: [TopicDto] })
  list(): Promise<TopicDto[]> {
    return this.topicsService.list();
  }
}
