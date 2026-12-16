import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isPgError, PgErrorCode } from '../database/pg-error.js';
import type { CreateFareDto } from './dto/create-fare.dto.js';
import type { UpdateFareDto } from './dto/update-fare.dto.js';
import { FaresRepository, type AdminFare, type RouteChoices } from './fares.repository.js';

@Injectable()
export class FaresService {
  constructor(private readonly fares: FaresRepository) {}

  list(): Promise<AdminFare[]> {
    return this.fares.list();
  }

  listChoices(): Promise<RouteChoices> {
    return this.fares.listChoices();
  }

  async get(id: string): Promise<AdminFare> {
    const fare = await this.fares.findById(id);
    if (!fare) throw new NotFoundException(`Fare ${id} not found`);
    return fare;
  }

  /** A new route to an area already there, or to a new area added with it (UAT feedback 4, item 7). */
  async create(dto: CreateFareDto): Promise<AdminFare> {
    if ((dto.serviceRegionId === undefined) === (dto.newRegion === undefined)) {
      throw new UnprocessableEntityException('Choose an area, or add a new one: send serviceRegionId or newRegion');
    }
    checkFromPrice(dto);
    if (dto.newRegion) {
      const taken = await this.fares.findRegionName(dto.newRegion.name);
      if (taken) throw new ConflictException(`There is already an area named ${taken}. Choose it from the list instead.`);
    }
    const id = await this.fares.insert(dto).catch(translateWriteError);
    return this.get(id);
  }

  async update(id: string, dto: UpdateFareDto): Promise<AdminFare> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('No fields to update');
    }
    checkFromPrice(dto);

    // Switching to a fixed price drops the "from" hint, which only applies to quote-on-request routes.
    const patch: UpdateFareDto =
      typeof dto.priceJpy === 'number' && dto.minPriceJpy === undefined ? { ...dto, minPriceJpy: null } : dto;

    const found = await this.fares.update(id, patch).catch(translateWriteError);
    if (!found) throw new NotFoundException(`Fare ${id} not found`);
    return this.get(id);
  }

  /** Removes the route; its area stays, so the route can be added again. Saved bookings keep their price. */
  async delete(id: string): Promise<void> {
    if (!(await this.fares.delete(id))) throw new NotFoundException(`Fare ${id} not found`);
  }
}

/** A "from" price is only for quote-on-request routes, never next to a fixed price. */
function checkFromPrice(dto: { priceJpy?: number | null; minPriceJpy?: number | null }): void {
  if (typeof dto.priceJpy === 'number' && typeof dto.minPriceJpy === 'number') {
    throw new UnprocessableEntityException('A fixed price cannot also have a "from" price');
  }
}

function translateWriteError(error: unknown): never {
  if (isPgError(error, PgErrorCode.CheckViolation, 'fares_min_price_only_when_quoted')) {
    throw new UnprocessableEntityException('A "from" price only applies to quote-on-request routes');
  }
  if (isPgError(error, PgErrorCode.UniqueViolation, 'fares_airport_region_key')) {
    throw new ConflictException('This airport already has a route to this area. Edit that route instead.');
  }
  if (isPgError(error, PgErrorCode.UniqueViolation, 'service_regions_name_key')) {
    throw new ConflictException('There is already an area with this name. Choose it from the list instead.');
  }
  if (isPgError(error, PgErrorCode.UniqueViolation, 'service_regions_code_key')) {
    throw new ConflictException('Another area with a similar name was added just now. Please try again.');
  }
  if (isPgError(error, PgErrorCode.ForeignKeyViolation, 'fares_airport_id_fkey')) {
    throw new UnprocessableEntityException('airportId does not match an airport');
  }
  if (isPgError(error, PgErrorCode.ForeignKeyViolation, 'fares_service_region_id_fkey')) {
    throw new UnprocessableEntityException('serviceRegionId does not match an area');
  }
  throw error;
}
