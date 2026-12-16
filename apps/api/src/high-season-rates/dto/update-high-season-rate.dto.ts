import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { trim } from '../../common/transforms.js';
import { DATE } from '../periods.js';

// Every column is NOT NULL: a field may be omitted, never null.
const present = (_: object, value: unknown) => value !== undefined;

export class UpdateHighSeasonRateDto {
  @ValidateIf(present)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @ValidateIf(present)
  @IsString()
  @Matches(DATE, { message: 'startsOn must be a date such as 2026-12-18' })
  startsOn?: string;

  @ValidateIf(present)
  @IsString()
  @Matches(DATE, { message: 'endsOn must be a date such as 2027-01-08' })
  endsOn?: string;

  @ValidateIf(present)
  @IsInt()
  @Min(1)
  @Max(100)
  percent?: number;

  @ValidateIf(present)
  @IsBoolean()
  isActive?: boolean;
}
