import { Module } from '@nestjs/common';
import { HighSeasonRatesController } from './high-season-rates.controller.js';
import { HighSeasonRatesRepository } from './high-season-rates.repository.js';
import { HighSeasonRatesService } from './high-season-rates.service.js';

@Module({
  controllers: [HighSeasonRatesController],
  providers: [HighSeasonRatesRepository, HighSeasonRatesService],
})
export class HighSeasonRatesModule {}
