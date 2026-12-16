import { BadRequestException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { isPgError, PgErrorCode } from '../database/pg-error.js';
import type { CreateHighSeasonRateDto } from './dto/create-high-season-rate.dto.js';
import type { UpdateHighSeasonRateDto } from './dto/update-high-season-rate.dto.js';
import { HighSeasonRatesRepository, type HighSeasonRate } from './high-season-rates.repository.js';
import { overlapMessage, periodDatesProblem } from './periods.js';

/**
 * High-season periods (UAT feedback 4, item 9). PricingService reads the periods that are On; saved
 * bookings keep the price they were booked at, so editing a period never changes one.
 */
@Injectable()
export class HighSeasonRatesService {
  constructor(private readonly rates: HighSeasonRatesRepository) {}

  list(): Promise<HighSeasonRate[]> {
    return this.rates.list();
  }

  async get(id: string): Promise<HighSeasonRate> {
    const rate = await this.rates.findById(id);
    if (!rate) throw new NotFoundException(`High-season period ${id} not found`);
    return rate;
  }

  async create(dto: CreateHighSeasonRateDto): Promise<HighSeasonRate> {
    const period = { startsOn: dto.startsOn, endsOn: dto.endsOn, isActive: dto.isActive ?? true };
    await this.checkPeriod(period, null);
    const id = await this.rates.insert(dto).catch((error: unknown) => this.translateWriteError(error, period, null));
    return this.get(id);
  }

  async update(id: string, dto: UpdateHighSeasonRateDto): Promise<HighSeasonRate> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('No fields to update');
    }
    const current = await this.get(id);
    // The dates and On/Off after the change, to check them together.
    const period = {
      startsOn: dto.startsOn ?? current.startsOn,
      endsOn: dto.endsOn ?? current.endsOn,
      isActive: dto.isActive ?? current.isActive,
    };
    await this.checkPeriod(period, id);
    const found = await this.rates.update(id, dto).catch((error: unknown) => this.translateWriteError(error, period, id));
    if (!found) throw new NotFoundException(`High-season period ${id} not found`);
    return this.get(id);
  }

  async delete(id: string): Promise<void> {
    if (!(await this.rates.delete(id))) throw new NotFoundException(`High-season period ${id} not found`);
  }

  /** Real dates, the end not before the start, and, when On, no day shared with another period that is On. */
  private async checkPeriod(period: { startsOn: string; endsOn: string; isActive: boolean }, id: string | null) {
    const problem = periodDatesProblem(period.startsOn, period.endsOn);
    if (problem) throw new UnprocessableEntityException(problem);
    if (!period.isActive) return;
    const overlap = await this.rates.findOverlap(period.startsOn, period.endsOn, id);
    if (overlap) throw new UnprocessableEntityException(overlapMessage(overlap));
  }

  /** The database's own checks, for two admins saving at the same moment. */
  private async translateWriteError(
    error: unknown,
    period: { startsOn: string; endsOn: string },
    id: string | null,
  ): Promise<never> {
    if (isPgError(error, PgErrorCode.ExclusionViolation, 'high_season_rates_no_overlap')) {
      const overlap = await this.rates.findOverlap(period.startsOn, period.endsOn, id);
      throw new UnprocessableEntityException(
        overlap ? overlapMessage(overlap) : 'These dates overlap another period that is On',
      );
    }
    if (isPgError(error, PgErrorCode.CheckViolation, 'high_season_rates_ends_after_start')) {
      throw new UnprocessableEntityException("The end date can't be before the start date");
    }
    throw error;
  }
}
