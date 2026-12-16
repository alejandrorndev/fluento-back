import { ApiProperty } from '@nestjs/swagger';

/** Respuesta de `GET /ping`: la API está despierta. */
export class PingResponseDto {
  @ApiProperty({ enum: [true], example: true })
  pong: true;
}
