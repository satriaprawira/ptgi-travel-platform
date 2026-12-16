import { apiRequest } from "./client";

// Mirrors apps/api/src/high-season-rates (UAT feedback 4, item 9).

/**
 * A high-season period: airport trips picked up from `startsOn` to `endsOn` (Tokyo dates, both included)
 * get `percent`% of their base fare added, before the 10% tax.
 */
export interface HighSeasonRate {
  id: string;
  /** Shown to customers on the price line, e.g. "New Year high season +20%". */
  name: string;
  /** "YYYY-MM-DD". */
  startsOn: string;
  /** "YYYY-MM-DD". */
  endsOn: string;
  percent: number;
  /** Off periods are kept but not charged. */
  isActive: boolean;
}

export type HighSeasonRateInput = Omit<HighSeasonRate, "id">;

const BASE = "/admin/high-season-rates";

export const listHighSeasonRates = () => apiRequest<HighSeasonRate[]>(BASE);
export const createHighSeasonRate = (rate: HighSeasonRateInput) =>
  apiRequest<HighSeasonRate>(BASE, { method: "POST", body: rate });
export const updateHighSeasonRate = (id: string, update: Partial<HighSeasonRateInput>) =>
  apiRequest<HighSeasonRate>(`${BASE}/${id}`, { method: "PATCH", body: update });
export const deleteHighSeasonRate = (id: string) => apiRequest<void>(`${BASE}/${id}`, { method: "DELETE" });
