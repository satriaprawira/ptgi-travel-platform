import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { buildSetClause } from '../database/set-clause.js';
import type { CreateHighSeasonRateDto } from './dto/create-high-season-rate.dto.js';
import type { UpdateHighSeasonRateDto } from './dto/update-high-season-rate.dto.js';

export interface HighSeasonRate {
  id: string;
  name: string;
  /** Tokyo date, "YYYY-MM-DD", included. */
  startsOn: string;
  /** Tokyo date, "YYYY-MM-DD", included. */
  endsOn: string;
  percent: number;
  isActive: boolean;
  updatedAt: Date;
}

// Dates as "YYYY-MM-DD" text: pg would turn a `date` into a JS Date at the server's local midnight.
const SELECT_RATES = `
  SELECT id, name, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn",
         percent, is_active AS "isActive", updated_at AS "updatedAt"
  FROM high_season_rates`;

// Latest first: the coming and current periods are the ones admins work on.
const LIST_RATES = `${SELECT_RATES}
  ORDER BY starts_on DESC, name`;

const FIND_RATE = `${SELECT_RATES}
  WHERE id = $1`;

const INSERT_RATE = `
  INSERT INTO high_season_rates (name, starts_on, ends_on, percent, is_active)
  VALUES ($1, $2, $3, $4, $5)
  RETURNING id`;

const DELETE_RATE = `
  DELETE FROM high_season_rates
  WHERE id = $1`;

// The period that is On and shares a day with these dates, other than the one being edited.
const FIND_OVERLAP = `
  SELECT name, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn"
  FROM high_season_rates
  WHERE is_active
    AND id IS DISTINCT FROM $1
    AND daterange(starts_on, ends_on, '[]') && daterange($2::date, $3::date, '[]')
  ORDER BY starts_on
  LIMIT 1`;

// Code-side whitelist for PATCH (design doc 7.1): only these columns can appear in SET.
const UPDATABLE_COLUMNS: { [K in keyof UpdateHighSeasonRateDto]-?: string } = {
  name: 'name',
  startsOn: 'starts_on',
  endsOn: 'ends_on',
  percent: 'percent',
  isActive: 'is_active',
};

@Injectable()
export class HighSeasonRatesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(): Promise<HighSeasonRate[]> {
    const { rows } = await this.db.query<HighSeasonRate>(LIST_RATES);
    return rows;
  }

  async findById(id: string): Promise<HighSeasonRate | null> {
    const { rows } = await this.db.query<HighSeasonRate>(FIND_RATE, [id]);
    return rows[0] ?? null;
  }

  async insert(dto: CreateHighSeasonRateDto): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(INSERT_RATE, [
      dto.name,
      dto.startsOn,
      dto.endsOn,
      dto.percent,
      dto.isActive ?? true,
    ]);
    return rows[0].id;
  }

  /** Returns false when no period has this id. `patch` must set at least one column. */
  async update(id: string, patch: UpdateHighSeasonRateDto): Promise<boolean> {
    const set = buildSetClause(patch, UPDATABLE_COLUMNS);
    const { rowCount } = await this.db.query(
      `UPDATE high_season_rates SET ${set.sql} WHERE id = $${set.values.length + 1}`,
      [...set.values, id],
    );
    return rowCount === 1;
  }

  async delete(id: string): Promise<boolean> {
    const { rowCount } = await this.db.query(DELETE_RATE, [id]);
    return rowCount === 1;
  }

  async findOverlap(
    startsOn: string,
    endsOn: string,
    exceptId: string | null,
  ): Promise<{ name: string; startsOn: string; endsOn: string } | null> {
    const { rows } = await this.db.query<{ name: string; startsOn: string; endsOn: string }>(FIND_OVERLAP, [
      exceptId,
      startsOn,
      endsOn,
    ]);
    return rows[0] ?? null;
  }
}
