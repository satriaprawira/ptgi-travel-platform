import { apiRequest } from "./client";

// Mirrors apps/api/src/fares (admin route pricing).

export interface AdminFare {
  id: string;
  airport: { id: string; code: string; name: string };
  region: { id: string; code: string; name: string; inside23Wards: boolean };
  zone: string;
  /** null = quote on request ("will be adjusted"). */
  priceJpy: number | null;
  /** "From ¥N" hint while quote on request. */
  minPriceJpy: number | null;
  isActive: boolean;
}

export interface FareUpdate {
  zone?: string;
  priceJpy?: number | null;
  minPriceJpy?: number | null;
  isActive?: boolean;
}

/** What "+ Add Route" offers: the airports (fixed: Haneda and Narita) and every area, 23 wards first. */
export interface RouteChoices {
  airports: { id: string; code: string; name: string }[];
  regions: { id: string; code: string; name: string; inside23Wards: boolean }[];
}

/**
 * A new route to an existing area (`serviceRegionId`) or to a new one (`newRegion`), never both. A new
 * area can't be renamed or deleted later (UAT feedback 4, item 7).
 */
export interface NewFare {
  airportId: string;
  serviceRegionId?: string;
  newRegion?: { name: string; inside23Wards: boolean };
  zone: string;
  /** null = quote on request. */
  priceJpy: number | null;
  minPriceJpy?: number | null;
  isActive: boolean;
}

export const listFares = () => apiRequest<AdminFare[]>("/admin/fares");
export const listRouteChoices = () => apiRequest<RouteChoices>("/admin/fares/choices");
export const createFare = (fare: NewFare) => apiRequest<AdminFare>("/admin/fares", { method: "POST", body: fare });
export const updateFare = (id: string, update: FareUpdate) =>
  apiRequest<AdminFare>(`/admin/fares/${id}`, { method: "PATCH", body: update });
export const deleteFare = (id: string) => apiRequest<void>(`/admin/fares/${id}`, { method: "DELETE" });
