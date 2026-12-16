"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../AdminDashboard.module.css";
import { FormModal, PanelHead, TableMessage, badgeClass } from "./ui";
import { yen } from "@/lib/api/format";
import {
  createFare,
  deleteFare,
  listFares,
  listRouteChoices,
  updateFare,
  type AdminFare,
  type FareUpdate,
  type NewFare,
  type RouteChoices,
} from "@/lib/api/fares";

type PriceMode = "fixed" | "quote";

interface FormState {
  zone: string;
  mode: PriceMode;
  priceJpy: string;
  minPriceJpy: string;
  isActive: boolean;
}

/** "+ Add Route": the price fields plus the airport and the area, an existing one or a new one. */
interface AddState extends FormState {
  airportId: string;
  /** An area's id, or NEW_AREA. */
  regionId: string;
  newName: string;
  newInside23Wards: boolean;
}

const NEW_AREA = "new";

const formFrom = (fare: AdminFare): FormState => ({
  zone: fare.zone,
  mode: fare.priceJpy === null ? "quote" : "fixed",
  priceJpy: fare.priceJpy === null ? "" : String(fare.priceJpy),
  minPriceJpy: fare.minPriceJpy === null ? "" : String(fare.minPriceJpy),
  isActive: fare.isActive,
});

function priceText(fare: AdminFare): string {
  if (fare.priceJpy !== null) return yen(fare.priceJpy);
  return fare.minPriceJpy !== null ? `Quote · from ${yen(fare.minPriceJpy)}` : "Quote on request";
}

/** "Narita Airport" → "Narita". */
const shortAirportName = (name: string) => name.replace(/ Airport$/, "");

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

interface Props {
  title: string;
  description: string;
  showToast: (message: string) => void;
  /** Admins add, edit and delete routes; staff see the prices only (the API refuses their changes too). */
  canEdit: boolean;
}

export default function RoutePricing({ title, description, showToast, canEdit }: Props) {
  const [fares, setFares] = useState<AdminFare[]>([]);
  // The airports (fixed: Haneda and Narita) and every area, for the tabs and "+ Add Route".
  const [choices, setChoices] = useState<RouteChoices | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [airportId, setAirportId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editing, setEditing] = useState<AdminFare | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [adding, setAdding] = useState<AddState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [list, routeChoices] = await Promise.all([listFares(), listRouteChoices()]);
      setFares(list);
      setChoices(routeChoices);
      setAirportId((current) => current ?? routeChoices.airports[0]?.id ?? null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // From the airports list, not the routes, so an airport whose routes were all deleted still has its tab.
  const airports = choices?.airports ?? [];
  const query = search.trim().toLowerCase();
  const visible = fares.filter(
    (fare) =>
      fare.airport.id === airportId &&
      (query === "" || fare.region.name.toLowerCase().includes(query) || fare.zone.toLowerCase() === query),
  );

  /** Areas without a route at this airport yet: the ones "+ Add Route" offers. */
  const freeRegions = (forAirportId: string) =>
    (choices?.regions ?? []).filter(
      (region) => !fares.some((fare) => fare.airport.id === forAirportId && fare.region.id === region.id),
    );

  const openEdit = (fare: AdminFare) => {
    setEditing(fare);
    setForm(formFrom(fare));
    setFormError(null);
  };
  const closeEdit = () => {
    setEditing(null);
    setForm(null);
  };
  const patchForm = (patch: Partial<FormState>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  const openAdd = () => {
    const forAirportId = airportId ?? airports[0]?.id;
    if (!forAirportId) return;
    setAdding({
      airportId: forAirportId,
      regionId: freeRegions(forAirportId)[0]?.id ?? NEW_AREA,
      newName: "",
      newInside23Wards: false,
      zone: "",
      mode: "fixed",
      priceJpy: "",
      minPriceJpy: "",
      isActive: true,
    });
    setFormError(null);
  };
  const closeAdd = () => setAdding(null);
  const patchAdd = (patch: Partial<AddState>) => setAdding((prev) => (prev ? { ...prev, ...patch } : prev));

  // Another airport: keep the chosen area if it has no route there either, otherwise offer the first free one.
  const changeAddAirport = (nextAirportId: string) =>
    setAdding((prev) => {
      if (!prev) return prev;
      const free = freeRegions(nextAirportId);
      const keep = prev.regionId === NEW_AREA || free.some((region) => region.id === prev.regionId);
      return { ...prev, airportId: nextAirportId, regionId: keep ? prev.regionId : (free[0]?.id ?? NEW_AREA) };
    });

  const save = async () => {
    if (!editing || !form) return;
    const original = formFrom(editing);
    const update: FareUpdate = {};
    if (form.zone !== original.zone) update.zone = form.zone;
    if (form.isActive !== original.isActive) update.isActive = form.isActive;
    if (form.mode === "fixed") {
      if (original.mode !== "fixed" || form.priceJpy !== original.priceJpy) update.priceJpy = Number(form.priceJpy);
    } else {
      const minPrice = form.minPriceJpy.trim() === "" ? null : Number(form.minPriceJpy);
      if (original.mode !== "quote") update.priceJpy = null;
      if (original.mode !== "quote" || form.minPriceJpy !== original.minPriceJpy) update.minPriceJpy = minPrice;
    }
    if (Object.keys(update).length === 0) {
      closeEdit();
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      // Fixed → quote sends priceJpy: null plus the "from" hint together; quote → fixed sends only the
      // price and the API clears the hint. Either way it's one UPDATE, checked as a whole.
      await updateFare(editing.id, update);
      showToast(`${editing.airport.code} ⇄ ${editing.region.name} updated`);
      closeEdit();
      await load();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const saveNew = async () => {
    if (!adding) return;
    const fare: NewFare = {
      airportId: adding.airportId,
      ...(adding.regionId === NEW_AREA
        ? { newRegion: { name: adding.newName.trim(), inside23Wards: adding.newInside23Wards } }
        : { serviceRegionId: adding.regionId }),
      zone: adding.zone,
      priceJpy: adding.mode === "fixed" ? Number(adding.priceJpy) : null,
      ...(adding.mode === "quote" && adding.minPriceJpy.trim() !== "" ? { minPriceJpy: Number(adding.minPriceJpy) } : {}),
      isActive: adding.isActive,
    };

    setSaving(true);
    setFormError(null);
    try {
      // A new area is created together with its route, in one transaction.
      const created = await createFare(fare);
      showToast(`${created.airport.code} ⇄ ${created.region.name} added`);
      setAirportId(created.airport.id);
      closeAdd();
      await load();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (fare: AdminFare) => {
    try {
      await updateFare(fare.id, { isActive: !fare.isActive });
      showToast(`${fare.airport.code} ⇄ ${fare.region.name} ${fare.isActive ? "hidden from" : "shown in"} the booking form`);
      await load();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  // The area stays, so the route can be added again. Saved bookings keep their price.
  const remove = async (fare: AdminFare) => {
    const message =
      `Delete the route ${fare.airport.name} ⇄ ${fare.region.name}? Customers won't be able to book it, and this ` +
      "can't be undone. To take it off the booking form for now, use Hide instead.";
    if (!window.confirm(message)) return;
    setDeletingId(fare.id);
    try {
      await deleteFare(fare.id);
      showToast(`${fare.airport.code} ⇄ ${fare.region.name} deleted`);
      await load();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setDeletingId(null);
    }
  };

  const addAirport = adding ? airports.find((airport) => airport.id === adding.airportId) : undefined;
  const addFreeRegions = adding ? freeRegions(adding.airportId) : [];

  return (
    <>
      <PanelHead
        title={title}
        description={description}
        action={
          canEdit && (
            <button className={styles.btnPrimary} onClick={openAdd} disabled={loading || !!loadError || !choices}>
              + Add Route
            </button>
          )
        }
      />

      {!canEdit && (
        <p className={styles.viewOnly}>View only: ask an admin to change prices.</p>
      )}

      {loadError && (
        <div className={styles.alert} role="alert">
          <span>Couldn&apos;t load route prices: {loadError}</span>
          <button className={styles.iconBtn} onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      <div className={styles.filters}>
        {airports.map((airport) => (
          <button
            key={airport.id}
            className={airport.id === airportId ? styles.btnPrimary : styles.btnSecondary}
            onClick={() => setAirportId(airport.id)}
          >
            {airport.name}
          </button>
        ))}
        <input
          type="text"
          placeholder="Search area or zone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search area or zone"
        />
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Zone</th>
              <th>Area</th>
              <th>Base fare (Standard car)</th>
              <th>Booking form</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && fares.length === 0 ? (
              <TableMessage colSpan={5}>Loading route prices…</TableMessage>
            ) : visible.length === 0 ? (
              <TableMessage colSpan={5}>{loadError ? "—" : "No routes match."}</TableMessage>
            ) : (
              visible.map((fare) => (
                <tr key={fare.id}>
                  <td className={styles.mono}>{fare.zone}</td>
                  <td>
                    {fare.region.name}
                    <span className={styles.cellSub}>{fare.region.inside23Wards ? "Tokyo 23 wards" : "Outside 23 wards"}</span>
                  </td>
                  <td className={styles.mono}>{priceText(fare)}</td>
                  <td>
                    <span className={badgeClass(fare.isActive ? "success" : "muted")}>
                      {fare.isActive ? "Shown" : "Hidden"}
                    </span>
                  </td>
                  <td>
                    {canEdit && (
                      <div className={styles.rowActions}>
                        <button className={styles.iconBtn} onClick={() => openEdit(fare)}>
                          Edit
                        </button>
                        <button className={styles.iconBtn} onClick={() => void toggleActive(fare)}>
                          {fare.isActive ? "Hide" : "Show"}
                        </button>
                        <button
                          className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                          onClick={() => void remove(fare)}
                          disabled={deletingId === fare.id}
                        >
                          {deletingId === fare.id ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && !loadError && (
        <p className={styles.offeredNote}>
          <strong>One price per route, both directions.</strong>
          <span>
            The fare applies from the airport to the area and back. Vehicle and time surcharges are added on top.
            A hidden route disappears from the booking form&apos;s area list for that airport.
          </span>
        </p>
      )}

      <FormModal
        open={editing !== null}
        title={editing ? `${editing.airport.name} ⇄ ${editing.region.name}` : "Edit route"}
        error={formError}
        saving={saving}
        onClose={closeEdit}
        onSubmit={() => void save()}
      >
        {form && <PriceFields idPrefix="fare" form={form} onChange={patchForm} />}
      </FormModal>

      <FormModal
        open={adding !== null}
        title="Add Route"
        error={formError}
        saving={saving}
        onClose={closeAdd}
        onSubmit={() => void saveNew()}
      >
        {adding && (
          <>
            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="new-fare-airport">Airport</label>
                <select id="new-fare-airport" value={adding.airportId} onChange={(e) => changeAddAirport(e.target.value)}>
                  {airports.map((airport) => (
                    <option key={airport.id} value={airport.id}>
                      {airport.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="new-fare-area">Area</label>
                <select id="new-fare-area" value={adding.regionId} onChange={(e) => patchAdd({ regionId: e.target.value })}>
                  {addFreeRegions.map((region) => (
                    <option key={region.id} value={region.id}>
                      {region.name}
                    </option>
                  ))}
                  <option value={NEW_AREA}>New area…</option>
                </select>
              </div>
            </div>
            {adding.regionId === NEW_AREA ? (
              <>
                <div className={styles.grid2}>
                  <div className={styles.field}>
                    <label htmlFor="new-fare-area-name">New area name</label>
                    <input
                      id="new-fare-area-name"
                      required
                      maxLength={60}
                      placeholder="e.g. Chiba (Makuhari)"
                      value={adding.newName}
                      onChange={(e) => patchAdd({ newName: e.target.value })}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="new-fare-area-where">Where</label>
                    <select
                      id="new-fare-area-where"
                      value={adding.newInside23Wards ? "inside" : "outside"}
                      onChange={(e) => patchAdd({ newInside23Wards: e.target.value === "inside" })}
                    >
                      <option value="outside">Outside Tokyo 23 wards</option>
                      <option value="inside">Inside Tokyo 23 wards</option>
                    </select>
                  </div>
                </div>
                <p className={styles.fieldHint}>
                  Customers see this name in the booking form. It can&apos;t be changed later.
                </p>
              </>
            ) : (
              addAirport && (
                <p className={styles.fieldHint}>
                  Areas that already have a {shortAirportName(addAirport.name)} route aren&apos;t listed: edit those on
                  the page.
                </p>
              )
            )}
            <PriceFields idPrefix="new-fare" form={adding} onChange={patchAdd} />
          </>
        )}
      </FormModal>
    </>
  );
}

/** Zone, fixed price or quote on request (with an optional "from" price), and Shown or Hidden. */
function PriceFields({
  idPrefix,
  form,
  onChange,
}: {
  idPrefix: string;
  form: FormState;
  onChange: (patch: Partial<FormState>) => void;
}) {
  return (
    <>
      <div className={styles.grid2}>
        <div className={styles.field}>
          <label htmlFor={`${idPrefix}-zone`}>Zone</label>
          <input
            id={`${idPrefix}-zone`}
            required
            maxLength={1}
            pattern="[A-Za-z]"
            title="A single letter"
            value={form.zone}
            onChange={(e) => onChange({ zone: e.target.value.toUpperCase() })}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={`${idPrefix}-mode`}>Pricing</label>
          <select id={`${idPrefix}-mode`} value={form.mode} onChange={(e) => onChange({ mode: e.target.value as PriceMode })}>
            <option value="fixed">Fixed price</option>
            <option value="quote">Quote on request</option>
          </select>
        </div>
      </div>
      {form.mode === "fixed" ? (
        <div className={styles.field}>
          <label htmlFor={`${idPrefix}-price`}>Base fare (¥, Standard car)</label>
          <input
            id={`${idPrefix}-price`}
            type="number"
            required
            min={1}
            max={1000000}
            step={1}
            placeholder="e.g. 11000"
            value={form.priceJpy}
            onChange={(e) => onChange({ priceJpy: e.target.value })}
          />
        </div>
      ) : (
        <div className={styles.field}>
          <label htmlFor={`${idPrefix}-min`}>&quot;From&quot; price shown to customers (¥, optional)</label>
          <input
            id={`${idPrefix}-min`}
            type="number"
            min={1}
            max={1000000}
            step={1}
            placeholder="e.g. 13000"
            value={form.minPriceJpy}
            onChange={(e) => onChange({ minPriceJpy: e.target.value })}
          />
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={`${idPrefix}-active`}>Booking form</label>
        <select
          id={`${idPrefix}-active`}
          value={form.isActive ? "shown" : "hidden"}
          onChange={(e) => onChange({ isActive: e.target.value === "shown" })}
        >
          <option value="shown">Shown</option>
          <option value="hidden">Hidden</option>
        </select>
      </div>
    </>
  );
}
