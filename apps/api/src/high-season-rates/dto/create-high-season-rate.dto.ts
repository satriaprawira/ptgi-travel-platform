import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { trim } from '../../common/transforms.js';
import { DATE } from '../periods.js';

/**
 * A high-season period: from `startsOn` to `endsOn` (Tokyo dates, both included), airport trips picked up
 * in it get `percent`% of their base fare added, before tax. Real calendar dates and the end not before the
 * start are checked by the service.
 */
export class CreateHighSeasonRateDto {
  /** Shown on the price line, e.g. "New Year high season +20%". */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsString()
  @Matches(DATE, { message: 'startsOn must be a date such as 2026-12-18' })
  startsOn: string;

  @IsString()
  @Matches(DATE, { message: 'endsOn must be a date such as 2027-01-08' })
  endsOn: string;

  @IsInt()
  @Min(1)
  @Max(100)
  percent: number;

  /** Off periods are kept but not charged. Defaults to On. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
