import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { trim } from '../../common/transforms.js';

const present = (_: object, value: unknown) => value !== undefined;
const upperTrim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** An area admins add with its first route. Areas can't be renamed or deleted later (UAT feedback 4, item 7). */
export class NewRegionDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsBoolean()
  inside23Wards: boolean;
}

/**
 * A new route: Haneda or Narita (airports themselves can't be added) to an area, either one already there
 * (`serviceRegionId`) or a new one (`newRegion`); exactly one of the two. `priceJpy: null` = quote on
 * request, optionally with a "from" price.
 */
export class CreateFareDto {
  @IsUUID()
  airportId: string;

  @ValidateIf(present)
  @IsUUID()
  serviceRegionId?: string;

  @ValidateIf(present)
  @IsObject()
  @ValidateNested()
  @Type(() => NewRegionDto)
  newRegion?: NewRegionDto;

  @Transform(upperTrim)
  @Matches(/^[A-Z]$/, { message: 'zone must be a single letter A–Z' })
  zone: string;

  /** Required: a number, or null for quote on request. */
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  priceJpy: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  minPriceJpy?: number | null;

  /** Shown on the site. Defaults to true. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
