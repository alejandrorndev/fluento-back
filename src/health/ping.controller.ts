import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator.js';
import { PingResponseDto } from './ping-response.dto.js';

/**
 * Mantiene despierto el servicio de Render: lo llama un cron externo. No toca
 * la base (no despierta a Neon) ni la sesión, y no tiene límite de intentos.
 */
@ApiTags('health')
@Public()
@Controller('ping')
export class PingController {
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Responde si la API está despierta, sin tocar la base',
  })
  @ApiOkResponse({ type: PingResponseDto, description: 'La API responde.' })
  ping(): PingResponseDto {
    return { pong: true };
  }
}
