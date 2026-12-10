import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';
import { appConfig, type AppConfigType } from './common/config/app.config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  setupApp(app);
  const config = app.get<AppConfigType>(appConfig.KEY);
  await app.listen(config.port);
}
await bootstrap();
