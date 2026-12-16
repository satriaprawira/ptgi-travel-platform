import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { buildSetClause } from '../database/set-clause.js';
import { areaCode, uniqueCode } from './area-code.js';
import type { CreateFareDto, NewRegionDto } from './dto/create-fare.dto.js';
import type { UpdateFareDto } from './dto/update-fare.dto.js';

interface FareRow {
  id: string;
  zone: string;
  price_jpy: number | null;
  min_price_jpy: number | null;
  is_active: boolean;
  updated_at: Date;
  airport_id: string;
  airport_code: string;
  airport_name: string;
  region_id: string;
  region_code: string;
  region_name: string;
  inside_23_wards: boolean;
}

export interface AdminFare {
  id: string;
  airport: { id: string; code: string; name: string };
  region: { id: string; code: string; name: string; inside23Wards: boolean };
  zone: string;
  /** null = "will be adjusted": quote on request. */
  priceJpy: number | null;
  minPriceJpy: number | null;
  isActive: boolean;
  updatedAt: Date;
}

const SELECT_FARES = `
  SELECT f.id, f.zone, f.price_jpy, f.min_price_jpy, f.is_active, f.updated_at,
         a.id AS airport_id, a.code AS airport_code, a.name AS airport_name,
         r.id AS region_id, r.code AS region_code, r.name AS region_name, r.inside_23_wards
  FROM fares f
  JOIN airports a ON a.id = f.airport_id
  JOIN service_regions r ON r.id = f.service_region_id`;

// Same order as the staff price sheet: per airport, by zone, then area.
const LIST_FARES = `${SELECT_FARES}
  ORDER BY a.sort_order, f.zone, r.sort_order, r.name`;

const FIND_FARE = `${SELECT_FARES}
  WHERE f.id = $1`;

const INSERT_FARE = `
  INSERT INTO fares (airport_id, service_region_id, zone, price_jpy, min_price_jpy, is_active)
  VALUES ($1, $2, $3, $4, $5, $6)
  RETURNING id`;

const DELETE_FARE = `
  DELETE FROM fares
  WHERE id = $1`;

// What "+ Add Route" offers: the airports (fixed: Haneda and Narita) and every area, 23 wards first.
const LIST_AIRPORTS = `
  SELECT id, code, name
  FROM airports
  ORDER BY sort_order, name`;

const LIST_REGIONS = `
  SELECT id, code, name, inside_23_wards AS "inside23Wards"
  FROM service_regions
  ORDER BY inside_23_wards DESC, sort_order, name`;

const FIND_REGION_BY_NAME = `
  SELECT name
  FROM service_regions
  WHERE lower(name) = lower($1)`;

const LIST_CODES_LIKE = `
  SELECT code
  FROM service_regions
  WHERE code = $1 OR code LIKE $1 || '-%'`;

// A new area goes after the others of its group (inside or outside the 23 wards), so customers see it
// at the end of that list; "Other area" (sort_order 900) stays last.
const INSERT_REGION = `
  INSERT INTO service_regions (code, name, inside_23_wards, sort_order)
  SELECT $1::text, $2::text, $3::boolean, COALESCE(max(sort_order), 0) + 10
  FROM service_regions
  WHERE inside_23_wards = $3::boolean AND code <> 'outside-23-wards'
  RETURNING id`;

// Code-side whitelist for PATCH (design doc 7.1): only these columns can appear in SET.
const UPDATABLE_COLUMNS: { [K in keyof UpdateFareDto]-?: string } = {
  zone: 'zone',
  priceJpy: 'price_jpy',
  minPriceJpy: 'min_price_jpy',
  isActive: 'is_active',
};

export interface RouteChoices {
  airports: { id: string; code: string; name: string }[];
  regions: { id: string; code: string; name: string; inside23Wards: boolean }[];
}

function toFare(row: FareRow): AdminFare {
  return {
    id: row.id,
    airport: { id: row.airport_id, code: row.airport_code, name: row.airport_name },
    region: { id: row.region_id, code: row.region_code, name: row.region_name, inside23Wards: row.inside_23_wards },
    zone: row.zone,
    priceJpy: row.price_jpy,
    minPriceJpy: row.min_price_jpy,
    isActive: row.is_active,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class FaresRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(): Promise<AdminFare[]> {
    const { rows } = await this.db.query<FareRow>(LIST_FARES);
    return rows.map(toFare);
  }

  async findById(id: string): Promise<AdminFare | null> {
    const { rows } = await this.db.query<FareRow>(FIND_FARE, [id]);
    return rows[0] ? toFare(rows[0]) : null;
  }

  async listChoices(): Promise<RouteChoices> {
    const [airports, regions] = await Promise.all([
      this.db.query<RouteChoices['airports'][number]>(LIST_AIRPORTS),
      this.db.query<RouteChoices['regions'][number]>(LIST_REGIONS),
    ]);
    return { airports: airports.rows, regions: regions.rows };
  }

  /** The name of an area with this name, ignoring upper and lower case, or null. */
  async findRegionName(name: string): Promise<string | null> {
    const { rows } = await this.db.query<{ name: string }>(FIND_REGION_BY_NAME, [name]);
    return rows[0]?.name ?? null;
  }

  /** Adds the route, and first its new area when `dto.newRegion` is given, in one transaction. */
  async insert(dto: CreateFareDto): Promise<string> {
    return this.db.transaction(async (client) => {
      const regionId = dto.newRegion ? await this.insertRegion(client, dto.newRegion) : dto.serviceRegionId;
      const { rows } = await client.query<{ id: string }>(INSERT_FARE, [
        dto.airportId,
        regionId,
        dto.zone,
        dto.priceJpy,
        dto.minPriceJpy ?? null,
        dto.isActive ?? true,
      ]);
      return rows[0].id;
    });
  }

  private async insertRegion(client: PoolClient, region: NewRegionDto): Promise<string> {
    const base = areaCode(region.name);
    const { rows: taken } = await client.query<{ code: string }>(LIST_CODES_LIKE, [base]);
    const code = uniqueCode(base, taken.map((row) => row.code));
    const { rows } = await client.query<{ id: string }>(INSERT_REGION, [code, region.name, region.inside23Wards]);
    return rows[0].id;
  }

  /** Returns false when no fare has this id. The area stays, so the route can be added again. */
  async delete(id: string): Promise<boolean> {
    const { rowCount } = await this.db.query(DELETE_FARE, [id]);
    return rowCount === 1;
  }

  /** Returns false when no fare has this id. `patch` must set at least one column. */
  async update(id: string, patch: UpdateFareDto): Promise<boolean> {
    const set = buildSetClause(patch, UPDATABLE_COLUMNS);
    const { rowCount } = await this.db.query(
      `UPDATE fares SET ${set.sql} WHERE id = $${set.values.length + 1}`,
      [...set.values, id],
    );
    return rowCount === 1;
  }
}
