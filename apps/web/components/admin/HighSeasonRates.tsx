"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../AdminDashboard.module.css";
import { FormModal, PanelHead, TableMessage, badgeClass } from "./ui";
import type { BadgeVariant } from "@/lib/adminData";
import { calendarDate } from "@/lib/api/format";
import {
  createHighSeasonRate,
  deleteHighSeasonRate,
  listHighSeasonRates,
  updateHighSeasonRate,
  type HighSeasonRate,
  type HighSeasonRateInput,
} from "@/lib/api/highSeasonRates";

// High-season periods (UAT feedback 4, item 9): airport trips picked up in a period that is On get its
// percentage of the base fare added, before the 10% tax. The API keeps periods that are On from sharing a day.

interface FormState {
  name: string;
  startsOn: string;
  endsOn: string;
  percent: string;
  isActive: boolean;
}

const EMPTY_FORM: FormState = { name: "", startsOn: "", endsOn: "", percent: "", isActive: true };

const formFrom = (rate: HighSeasonRate): FormState => ({
  name: rate.name,
  startsOn: rate.startsOn,
  endsOn: rate.endsOn,
  percent: String(rate.percent),
  isActive: rate.isActive,
});

const inputFrom = (form: FormState): HighSeasonRateInput => ({
  name: form.name.trim(),
  startsOn: form.startsOn,
  endsOn: form.endsOn,
  percent: Number(form.percent),
  isActive: form.isActive,
});

const TOKYO_OFFSET_MS = 9 * 3_600_000; // Japan has no daylight saving time.
const todayInTokyo = () => new Date(Date.now() + TOKYO_OFFSET_MS).toISOString().slice(0, 10);

const dayNumber = (date: string) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;

/** "18 Dec 2026 – 8 Jan 2027". */
const datesText = (rate: { startsOn: string; endsOn: string }) =>
  `${calendarDate(rate.startsOn)} – ${calendarDate(rate.endsOn)}`;

/** The same with no-break spaces, so on a phone it wraps only as "18 Dec 2026 –" / "8 Jan 2027". */
const datesCell = (rate: { startsOn: string; endsOn: string }) =>
  datesText(rate).replace(/(\d+) (\w+) (\d+)/g, "$1\u00a0$2\u00a0$3").replace(" – ", "\u00a0– ");

function daysText(rate: HighSeasonRate): string {
  const days = dayNumber(rate.endsOn) - dayNumber(rate.startsOn) + 1;
  return days === 1 ? "1 day" : `${days} days`;
}

type Status = "on" | "off" | "ended";

const STATUS: Record<Status, { label: string; variant: BadgeVariant }> = {
  on: { label: "On", variant: "success" },
  off: { label: "Off", variant: "muted" },
  ended: { label: "Ended", variant: "muted" },
};

const statusOf = (rate: HighSeasonRate, today: string): Status =>
  rate.endsOn < today ? "ended" : rate.isActive ? "on" : "off";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

interface Props {
  title: string;
  description: string;
  showToast: (message: string) => void;
  /** Admins edit; staff see the periods only (the API refuses their changes too). */
  canEdit: boolean;
}

export default function HighSeasonRates({ title, description, showToast, canEdit }: Props) {
  const [rates, setRates] = useState<HighSeasonRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A Turn on / Turn off / Delete that failed, e.g. turning on a period that overlaps one that is On.
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // null = closed, "new" = adding.
  const [editing, setEditing] = useState<HighSeasonRate | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setRates(await listHighSeasonRates());
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const today = todayInTokyo();

  const openModal = (rate: HighSeasonRate | null) => {
    setEditing(rate ?? "new");
    setForm(rate ? formFrom(rate) : EMPTY_FORM);
    setFormError(null);
  };
  const closeModal = () => setEditing(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    if (!editing) return;
    const input = inputFrom(form);
    setSaving(true);
    setFormError(null);
    try {
      if (editing === "new") {
        await createHighSeasonRate(input);
        showToast(`${input.name} added`);
      } else {
        const original = inputFrom(formFrom(editing));
        const update = Object.fromEntries(
          (Object.keys(input) as (keyof HighSeasonRateInput)[])
            .filter((key) => input[key] !== original[key])
            .map((key) => [key, input[key]]),
        ) as Partial<HighSeasonRateInput>;
        if (Object.keys(update).length === 0) {
          closeModal();
          return;
        }
        await updateHighSeasonRate(editing.id, update);
        showToast(`${input.name} updated`);
      }
      setActionError(null);
      closeModal();
      await load();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (rate: HighSeasonRate) => {
    setBusyId(rate.id);
    setActionError(null);
    try {
      await updateHighSeasonRate(rate.id, { isActive: !rate.isActive });
      showToast(`${rate.name} turned ${rate.isActive ? "off" : "on"}`);
      await load();
    } catch (error) {
      setActionError(`Couldn't turn ${rate.isActive ? "off" : "on"} ${rate.name}: ${errorMessage(error)}`);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (rate: HighSeasonRate) => {
    const charging = statusOf(rate, today) === "on";
    const message = charging
      ? `Delete "${rate.name}" (${datesText(rate)})? New quotes for these dates won't include the +${rate.percent}% any more, and this can't be undone. To stop it for now, use Turn off instead.`
      : `Delete "${rate.name}" (${datesText(rate)})? This can't be undone.`;
    if (!window.confirm(message)) return;
    setBusyId(rate.id);
    setActionError(null);
    try {
      await deleteHighSeasonRate(rate.id);
      showToast(`${rate.name} deleted`);
      await load();
    } catch (error) {
      setActionError(`Couldn't delete ${rate.name}: ${errorMessage(error)}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PanelHead
        title={title}
        description={description}
        action={
          canEdit && (
            <button className={styles.btnPrimary} onClick={() => openModal(null)} disabled={loading || !!loadError}>
              + Add Period
            </button>
          )
        }
      />

      {!canEdit && <p className={styles.viewOnly}>View only: ask an admin to change high-season rates.</p>}

      {loadError && (
        <div className={styles.alert} role="alert">
          <span>Couldn&apos;t load high-season periods: {loadError}</span>
          <button className={styles.iconBtn} onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {actionError && (
        <div className={styles.alert} role="alert">
          <span>{actionError}</span>
          <button className={styles.iconBtn} onClick={() => setActionError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Period</th>
              <th>Dates</th>
              <th>Charge</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && rates.length === 0 ? (
              <TableMessage colSpan={5}>Loading high-season periods…</TableMessage>
            ) : rates.length === 0 ? (
              <TableMessage colSpan={5}>
                {loadError ? "—" : canEdit ? "No high-season periods yet. Add the first one." : "No high-season periods yet."}
              </TableMessage>
            ) : (
              rates.map((rate) => {
                const status = statusOf(rate, today);
                const busy = busyId === rate.id;
                return (
                  <tr key={rate.id}>
                    <td>{rate.name}</td>
                    <td className={styles.mono}>
                      {datesCell(rate)}
                      <span className={styles.cellSub}>{daysText(rate)}</span>
                    </td>
                    <td>
                      <span className={badgeClass("accent")}>+{rate.percent}%</span>
                      <span className={styles.cellSub}>of the base fare</span>
                    </td>
                    <td>
                      <span className={badgeClass(STATUS[status].variant)}>{STATUS[status].label}</span>
                    </td>
                    <td>
                      {canEdit && (
                        <div className={styles.rowActions}>
                          <button className={styles.iconBtn} onClick={() => openModal(rate)} disabled={busy}>
                            Edit
                          </button>
                          {status !== "ended" && (
                            <button className={styles.iconBtn} onClick={() => void toggleActive(rate)} disabled={busy}>
                              {rate.isActive ? "Turn off" : "Turn on"}
                            </button>
                          )}
                          <button
                            className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                            onClick={() => void remove(rate)}
                            disabled={busy}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {!loading && !loadError && (
        <p className={styles.offeredNote}>
          <strong>Applies by pickup date, not booking date.</strong>
          <span>
            A trip picked up on 20 Dec gets the 20% on its base fare even if it was booked in November. Saved bookings
            keep the price they were booked at. Car rentals aren&apos;t affected: staff quote them, season included. Two
            periods that are On can&apos;t share a day. The Fare and Policy page announces each period that is On until it
            ends.
          </span>
        </p>
      )}

      <FormModal
        open={editing !== null}
        title={editing === "new" ? "Add High-Season Period" : "Edit High-Season Period"}
        error={formError}
        saving={saving}
        onClose={closeModal}
        onSubmit={() => void save()}
      >
        <div className={styles.field}>
          <label htmlFor="season-name">Period name</label>
          <input
            id="season-name"
            required
            maxLength={60}
            placeholder="e.g. Golden Week"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </div>
        <p className={styles.fieldHint}>Shown to customers on the price line, e.g. &quot;Golden Week +15%&quot;.</p>
        <div className={styles.grid2}>
          <div className={styles.field}>
            <label htmlFor="season-start">Start date</label>
            <input
              id="season-start"
              type="date"
              required
              value={form.startsOn}
              onChange={(e) => set("startsOn", e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="season-end">End date</label>
            <input
              id="season-end"
              type="date"
              required
              min={form.startsOn || undefined}
              value={form.endsOn}
              onChange={(e) => set("endsOn", e.target.value)}
            />
          </div>
        </div>
        <p className={styles.fieldHint}>Both dates included, by the trip&apos;s pickup date (Japan time).</p>
        <div className={styles.grid2}>
          <div className={styles.field}>
            <label htmlFor="season-percent">Extra charge (%)</label>
            <input
              id="season-percent"
              type="number"
              required
              min={1}
              max={100}
              step={1}
              placeholder="e.g. 15"
              value={form.percent}
              onChange={(e) => set("percent", e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="season-active">Status</label>
            <select
              id="season-active"
              value={form.isActive ? "on" : "off"}
              onChange={(e) => set("isActive", e.target.value === "on")}
            >
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
        </div>
        <p className={styles.fieldHint}>Percentage of the route&apos;s base fare, added before tax. From 1 to 100.</p>
      </FormModal>
    </>
  );
}
