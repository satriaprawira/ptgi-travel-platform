"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import styles from "../AdminDashboard.module.css";
import RescheduleModal from "./RescheduleModal";
import { FormModal, PanelHead, TableMessage, badgeClass } from "./ui";
import type { BadgeVariant } from "@/lib/adminData";
import { bookingRoute, tripDateTime, yen } from "@/lib/api/format";
import {
  cancelBooking,
  confirmBooking,
  getAssignmentOptions,
  listBookingEmails,
  listBookings,
  listWaitlist,
  promoteBooking,
  retryBookingEmail,
  type AdminBooking,
  type AssignmentOptions,
  type BookingEmail,
  type BookingStatus,
} from "@/lib/api/bookings";

const STATUS: Record<BookingStatus, { label: string; variant: BadgeVariant }> = {
  new: { label: "New Request", variant: "indigo" },
  confirmed: { label: "Confirmed", variant: "success" },
  waitlisted: { label: "Waiting List", variant: "accent" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

type StatusFilter = "all" | BookingStatus;

const pickupText = (booking: AdminBooking) => tripDateTime(booking.pickupDate, booking.pickupTime);

// When the customer agreed to the Terms & Conditions, in Japan time.
const agreedAt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const routeText = bookingRoute;

function priceText(booking: AdminBooking): string {
  if (booking.finalTotalJpy !== null) return yen(booking.finalTotalJpy);
  // A car rental is priced entirely by staff (FT-4).
  if (booking.tripType === "other") return "On request";
  return booking.quoteRequired ? `from ${yen(booking.totalJpy)}` : yen(booking.totalJpy);
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

const EMAIL_KIND: Record<BookingEmail["kind"], string> = {
  staff_new_booking: "New booking (staff)",
  customer_received: "Reservation received",
  customer_confirmed: "Booking confirmed",
};

function emailStatusText(email: BookingEmail): string {
  switch (email.status) {
    case "sent":
      return email.transport === "log"
        ? "Logged only (email is off)"
        : `Sent ${email.sentAt ? agreedAt.format(new Date(email.sentAt)) : ""}`;
    case "pending":
      return email.lastError ? `Waiting to retry: ${email.lastError}` : "Waiting to send";
    case "failed":
      return `Failed: ${email.lastError ?? "unknown reason"}`;
    default:
      return email.lastError ?? "Not sent";
  }
}

interface Props {
  title: string;
  description: string;
  showToast: (message: string) => void;
}

export default function BookingsQueue({ title, description, showToast }: Props) {
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  // Waitlisted booking id → a car of its type is free for its time right now.
  const [slotFree, setSlotFree] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Confirming assigns the vehicle and driver for the trip, or a partner car (and the final price if it
  // was quoted).
  const [confirming, setConfirming] = useState<AdminBooking | null>(null);
  const [options, setOptions] = useState<AssignmentOptions | null>(null);
  const [assignWith, setAssignWith] = useState<"fleet" | "partner">("fleet");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [partner, setPartner] = useState({ vehicle: "", driverName: "", driverPhone: "" });
  const [finalPrice, setFinalPrice] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  // Email is switched on, so confirming this booking really emails the customer.
  const [emailsOn, setEmailsOn] = useState(false);
  // Moving a booking to another time (FT-10).
  const [editing, setEditing] = useState<AdminBooking | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [all, waiting] = await Promise.all([listBookings(), listWaitlist()]);
      setBookings(all);
      setSlotFree(Object.fromEntries(waiting.map((booking) => [booking.id, booking.slotFree])));
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const query = search.trim().toLowerCase();
  const visible = bookings.filter(
    (booking) =>
      (statusFilter === "all" || booking.status === statusFilter) &&
      (query === "" ||
        booking.reference.toLowerCase().includes(query) ||
        booking.passengerName.toLowerCase().includes(query)),
  );
  const newCount = bookings.filter((booking) => booking.status === "new").length;

  // Opens the confirm dialog with the vehicles and drivers that are free for this booking's time.
  // The first free vehicle is preselected, with its usual driver when that driver is free too.
  const startConfirm = async (booking: AdminBooking) => {
    setConfirming(booking);
    setOptions(null);
    setAssignWith(booking.holdsFleetCar ? "fleet" : "partner");
    setVehicleId("");
    setDriverId("");
    setPartner({ vehicle: "", driverName: "", driverPhone: "" });
    setFinalPrice("");
    setConfirmError(null);
    setEmailsOn(false);
    try {
      const [free, mail] = await Promise.all([
        getAssignmentOptions(booking.id),
        // Only decides a hint: it must never stop staff from confirming.
        listBookingEmails(booking.id).catch(() => null),
      ]);
      setEmailsOn(mail?.sending ?? false);
      setOptions(free);
      const vehicle = free.vehicles[0];
      setVehicleId(vehicle?.id ?? "");
      setDriverId(usualDriver(free, vehicle?.id) ?? free.drivers[0]?.id ?? "");
      // Nothing in the fleet is free: start on the partner car option.
      if (free.vehicles.length === 0 || free.drivers.length === 0) setAssignWith("partner");
    } catch (error) {
      setConfirmError(errorMessage(error));
    }
  };

  const chooseVehicle = (id: string) => {
    setVehicleId(id);
    const usual = options && usualDriver(options, id);
    if (usual) setDriverId(usual);
  };

  const confirm = async () => {
    if (!confirming) return;
    setBusyId(confirming.id);
    setConfirmError(null);
    try {
      const price = confirming.quoteRequired ? { finalTotalJpy: Number(finalPrice) } : {};
      await confirmBooking(
        confirming.id,
        assignWith === "fleet"
          ? { vehicleId, driverId, ...price }
          : {
              partner: {
                vehicle: partner.vehicle,
                driverName: partner.driverName,
                driverPhone: partner.driverPhone.trim() || null,
              },
              ...price,
            },
      );
      showToast(`${confirming.reference} confirmed${emailsOn ? " · email on its way" : ""}`);
      setConfirming(null);
      await load();
    } catch (error) {
      setConfirmError(errorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  // Waiting list → New Request. Normally it takes a hold on a car; with no car free, staff can move it
  // anyway (overbook) and confirm it with a partner car later (FT-11).
  const moveToBookings = async (booking: AdminBooking) => {
    const overbook = !slotFree[booking.id];
    if (
      overbook &&
      !window.confirm(
        `No ${booking.vehicleClassName} is free for ${booking.reference} at that time.\n\n` +
          "Move it to bookings anyway? It won't hold a fleet car: confirm it with a partner car, or a fleet car if one frees up.",
      )
    ) {
      return;
    }
    setBusyId(booking.id);
    try {
      await promoteBooking(booking.id, overbook);
      showToast(
        overbook
          ? `${booking.reference} is now a New Request (overbooked, no fleet car held)`
          : `${booking.reference} is now a New Request; a car is held for it`,
      );
      await load();
    } catch (error) {
      showToast(errorMessage(error));
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (booking: AdminBooking) => {
    if (!window.confirm(`Cancel booking ${booking.reference} for ${booking.passengerName}? Its car and driver are released.`)) {
      return;
    }
    setBusyId(booking.id);
    try {
      await cancelBooking(booking.id);
      showToast(`${booking.reference} cancelled`);
      await load();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PanelHead title={title} description={description} />

      {loadError && (
        <div className={styles.alert} role="alert">
          <span>Couldn&apos;t load bookings: {loadError}</span>
          <button className={styles.iconBtn} onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      <div className={styles.filters}>
        <input
          type="text"
          placeholder="Search passenger or booking number…"
          aria-label="Search passenger or booking number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          <option value="all">All statuses</option>
          <option value="new">New Request{newCount > 0 ? ` (${newCount})` : ""}</option>
          <option value="confirmed">Confirmed</option>
          <option value="waitlisted">Waiting List</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button className={styles.btnSecondary} onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Booking</th>
              <th>Passenger</th>
              <th>Route</th>
              <th>Pick-up</th>
              <th>Car type</th>
              <th>Price</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && bookings.length === 0 ? (
              <TableMessage colSpan={8}>Loading bookings…</TableMessage>
            ) : visible.length === 0 ? (
              <TableMessage colSpan={8}>
                {loadError ? "—" : bookings.length === 0 ? "No bookings yet." : "No bookings match."}
              </TableMessage>
            ) : (
              visible.map((booking) => (
                <Fragment key={booking.id}>
                  <tr>
                    <td className={styles.mono}>{booking.reference}</td>
                    <td>
                      {booking.salutation} {booking.passengerName}
                      <span className={styles.cellSub}>{booking.countryOrigin}</span>
                    </td>
                    <td>{routeText(booking)}</td>
                    <td>{pickupText(booking)}</td>
                    <td>{booking.vehicleLabel}</td>
                    <td className={styles.mono}>{priceText(booking)}</td>
                    <td>
                      <span className={badgeClass(STATUS[booking.status].variant)}>{STATUS[booking.status].label}</span>
                      {booking.status === "new" && !booking.holdsFleetCar && (
                        <span className={styles.cellSubWarn}>Overbooked: no fleet car held</span>
                      )}
                      {booking.status === "new" && booking.quoteRequired && (
                        <span className={styles.cellSub}>Needs a quote</span>
                      )}
                      {booking.status === "waitlisted" && (
                        <span className={styles.cellSub}>
                          {slotFree[booking.id] ? "A car is free now" : `No ${booking.vehicleClassName} free yet`}
                        </span>
                      )}
                      {booking.status === "confirmed" && booking.vehicle && booking.driver && (
                        <span className={styles.cellSub}>
                          {booking.driver.fullName} · {booking.vehicle.plateNumber}
                        </span>
                      )}
                      {booking.status === "confirmed" && booking.partner && (
                        <span className={styles.cellSub}>Partner: {booking.partner.driverName}</span>
                      )}
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <button
                          className={styles.iconBtn}
                          aria-expanded={openId === booking.id}
                          onClick={() => setOpenId(openId === booking.id ? null : booking.id)}
                        >
                          {openId === booking.id ? "Hide" : "Details"}
                        </button>
                        {booking.status === "new" && (
                          <button
                            className={styles.iconBtn}
                            onClick={() => void startConfirm(booking)}
                            disabled={busyId === booking.id}
                          >
                            Confirm
                          </button>
                        )}
                        {(booking.status === "new" || booking.status === "confirmed") && (
                          <button
                            className={styles.iconBtn}
                            onClick={() => setEditing(booking)}
                            disabled={busyId === booking.id}
                          >
                            Edit
                          </button>
                        )}
                        {booking.status === "waitlisted" && (
                          <button
                            className={styles.iconBtn}
                            onClick={() => void moveToBookings(booking)}
                            disabled={busyId === booking.id}
                            title={
                              slotFree[booking.id]
                                ? undefined
                                : "No car of this type is free at that time: it will hold no fleet car"
                            }
                          >
                            {slotFree[booking.id] ? "Move to bookings" : "Move anyway (overbook)"}
                          </button>
                        )}
                        {booking.status !== "cancelled" && (
                          <button
                            className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                            onClick={() => void cancel(booking)}
                            disabled={busyId === booking.id}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {openId === booking.id && (
                    <tr>
                      <td colSpan={8}>
                        <BookingDetails booking={booking} />
                        <BookingEmailsList bookingId={booking.id} showToast={showToast} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && !loadError && (
        <p className={styles.offeredNote}>
          <strong>A new request already holds a car of its type for the pick-up time.</strong>
          <span>
            Confirming assigns a specific vehicle and driver; neither can then be given to another confirmed
            booking that overlaps. Cancelling releases them. Bookings with a &ldquo;please inquire&rdquo; item
            also need your quoted price.
          </span>
          <span>
            A Waiting List request holds nothing: no car of its type was free. Once one is, Move to bookings turns
            it into a New Request. If none frees up, Move anyway overbooks it: it holds no fleet car, and you confirm
            it with a partner car.
          </span>
          <span>
            Edit moves a new or confirmed booking to another time. The new time must have a free car, including the
            buffer between bookings.
          </span>
        </p>
      )}

      <FormModal
        open={confirming !== null}
        title={confirming ? `Confirm ${confirming.reference}` : "Confirm booking"}
        error={confirmError}
        saving={confirming !== null && busyId === confirming.id}
        onClose={() => setConfirming(null)}
        onSubmit={() => void confirm()}
      >
        {confirming && (
          <>
            <p className={styles.fieldHint} style={{ margin: "0 0 14px" }}>
              {confirming.salutation} {confirming.passengerName} · {routeText(confirming)} · {pickupText(confirming)} ·{" "}
              {confirming.vehicleLabel}
            </p>
            {!options && !confirmError && <p className={styles.fieldHint}>Checking who is free at that time…</p>}
            {options && (
              <div className={styles.field}>
                <span className={styles.groupLabel}>Who does the trip</span>
                <div className={styles.choiceList} style={{ flexDirection: "row", gap: 18 }}>
                  <label>
                    <input
                      type="radio"
                      name="assign-with"
                      checked={assignWith === "fleet"}
                      onChange={() => setAssignWith("fleet")}
                    />
                    Fleet vehicle
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="assign-with"
                      checked={assignWith === "partner"}
                      onChange={() => setAssignWith("partner")}
                    />
                    Partner vehicle
                  </label>
                </div>
              </div>
            )}
            {options && assignWith === "partner" && (
              <>
                <div className={styles.field}>
                  <label htmlFor="partner-vehicle">Partner vehicle</label>
                  <input
                    id="partner-vehicle"
                    required
                    maxLength={120}
                    placeholder="e.g. Toyota Alphard · Tokyo Limo Co."
                    value={partner.vehicle}
                    onChange={(e) => setPartner((prev) => ({ ...prev, vehicle: e.target.value }))}
                  />
                </div>
                <div className={styles.grid2}>
                  <div className={styles.field}>
                    <label htmlFor="partner-driver">Driver name</label>
                    <input
                      id="partner-driver"
                      required
                      maxLength={100}
                      value={partner.driverName}
                      onChange={(e) => setPartner((prev) => ({ ...prev, driverName: e.target.value }))}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="partner-phone">Driver phone (optional)</label>
                    <input
                      id="partner-phone"
                      type="tel"
                      placeholder="+81 90-0000-0000"
                      value={partner.driverPhone}
                      onChange={(e) => setPartner((prev) => ({ ...prev, driverPhone: e.target.value }))}
                    />
                  </div>
                </div>
                <p className={styles.fieldHint}>A partner car doesn&apos;t use any fleet vehicle or driver.</p>
              </>
            )}
            {options && assignWith === "fleet" && (
              <>
                <div className={styles.field}>
                  <label htmlFor="booking-vehicle">Vehicle</label>
                  <select
                    id="booking-vehicle"
                    required
                    value={vehicleId}
                    onChange={(e) => chooseVehicle(e.target.value)}
                  >
                    {options.vehicles.length === 0 && <option value="">No vehicle of this type is free</option>}
                    {options.vehicles.map((vehicle) => (
                      <option key={vehicle.id} value={vehicle.id}>
                        {vehicle.model} · {vehicle.plateNumber}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.field}>
                  <label htmlFor="booking-driver">Driver</label>
                  <select id="booking-driver" required value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                    {options.drivers.length === 0 && <option value="">No driver is free</option>}
                    {options.drivers.map((driver) => (
                      <option key={driver.id} value={driver.id}>
                        {driver.fullName}
                        {driver.id === usualDriver(options, vehicleId) ? " (usual driver)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <p className={styles.fieldHint}>
                  Only Available vehicles of this car type and Available drivers with no other confirmed trip at
                  that time are listed.
                </p>
              </>
            )}
            {confirming.quoteRequired && (
              <div className={styles.field}>
                <label htmlFor="booking-final-price">
                  {confirming.tripType === "other" ? (
                    <>Rental price (¥), including extras and 10% tax — customer was shown &ldquo;price on request&rdquo;</>
                  ) : (
                    <>Final price (¥), including 10% tax — customer was shown &ldquo;from {yen(confirming.totalJpy)}&rdquo;</>
                  )}
                </label>
                <input
                  id="booking-final-price"
                  type="number"
                  required
                  min={1}
                  max={10000000}
                  step={1}
                  placeholder={confirming.tripType === "other" ? "e.g. 30000" : `e.g. ${confirming.totalJpy}`}
                  value={finalPrice}
                  onChange={(e) => setFinalPrice(e.target.value)}
                />
              </div>
            )}
            {emailsOn && (
              <p className={styles.fieldHint}>Confirming emails a confirmation to {confirming.email}.</p>
            )}
          </>
        )}
      </FormModal>

      <RescheduleModal
        booking={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setEditing(null);
          showToast(`${saved.reference} moved to ${pickupText(saved)}`);
          void load();
        }}
      />
    </>
  );
}

/** The driver who normally drives this vehicle, if they are among the free drivers. */
function usualDriver(options: AssignmentOptions, vehicleId: string | undefined): string | null {
  const usual = options.vehicles.find((vehicle) => vehicle.id === vehicleId)?.usualDriverId;
  return usual && options.drivers.some((driver) => driver.id === usual) ? usual : null;
}

/** The booking's automated emails and how each one went. A failed one can be sent again. */
function BookingEmailsList({ bookingId, showToast }: { bookingId: string; showToast: (message: string) => void }) {
  const [emails, setEmails] = useState<BookingEmail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEmails((await listBookingEmails(bookingId)).emails);
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [bookingId]);

  useEffect(() => {
    void load();
  }, [load]);

  // While something is waiting to go out, keep the status current.
  useEffect(() => {
    if (!emails?.some((email) => email.status === "pending")) return;
    const timer = setTimeout(() => void load(), 4000);
    return () => clearTimeout(timer);
  }, [emails, load]);

  const retry = async (email: BookingEmail) => {
    setRetryingId(email.id);
    try {
      setEmails((await retryBookingEmail(bookingId, email.id)).emails);
    } catch (retryError) {
      showToast(errorMessage(retryError));
      await load();
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <section className={styles.bookingEmails} aria-label="Emails">
      <h4>Emails</h4>
      {error && <p className={styles.fieldHint}>Couldn&apos;t load the emails: {error}</p>}
      {!error && emails === null && <p className={styles.fieldHint}>Loading…</p>}
      {!error && emails?.length === 0 && <p className={styles.fieldHint}>No emails for this booking.</p>}
      {emails && emails.length > 0 && (
        <ul>
          {emails.map((email) => (
            <li key={email.id}>
              <span>{EMAIL_KIND[email.kind]}</span>
              <span className={styles.emailTo}>{email.toAddress}</span>
              <span className={email.status === "failed" ? styles.emailFailed : styles.emailStatus}>
                {emailStatusText(email)}
              </span>
              {email.status === "failed" ? (
                <button className={styles.iconBtn} onClick={() => void retry(email)} disabled={retryingId === email.id}>
                  Retry
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BookingDetails({ booking }: { booking: AdminBooking }) {
  const ages = [
    booking.ageAdults && "adults",
    booking.ageChildren && "children (2–12)",
    booking.ageInfants && "infants (0–2)",
  ].filter(Boolean);

  const items: [string, string | null][] = [
    [booking.direction === "from_airport" ? "Drop-off address" : "Pick-up address", booking.address],
    ["Drop-off address", booking.dropoffAddress],
    ["Car rental", booking.rentalHours ? `${booking.rentalHours} ${booking.rentalHours === 1 ? "hour" : "hours"}` : null],
    [booking.direction === "from_airport" ? "Arrival terminal" : "Departure terminal", booking.terminal],
    ["Flight", booking.flightCode],
    ["Passengers", booking.passengers],
    ["Ages travelling", ages.join(", ") || null],
    ["Luggage", booking.luggage],
    ["Oversized luggage", booking.oversizedLuggage],
    ["Contact", `${booking.email} · ${booking.phoneCountryCode} ${booking.phone}`],
    ["Booked by", booking.bookerName],
    ["Payment", booking.paymentLabel],
    [
      booking.status === "cancelled" ? "Was assigned to" : "Assigned",
      booking.vehicle && booking.driver
        ? `${booking.driver.fullName} (${booking.driver.phone}) · ${booking.vehicle.model} ${booking.vehicle.plateNumber}`
        : booking.partner
          ? `Partner car: ${booking.partner.vehicle} · ${booking.partner.driverName}${booking.partner.driverPhone ? ` (${booking.partner.driverPhone})` : ""}`
          : null,
    ],
    ["Fleet car", booking.status === "new" && !booking.holdsFleetCar ? "None held (overbooked)" : null],
    ["Extras", booking.addOns.map((a) => `${a.label} × ${a.quantity}`).join(", ") || null],
    ["Used our service", booking.timesUsed],
    ["Other requests", booking.additionalRequests],
    ["Pets", booking.petInfo],
    [
      "Terms & Conditions",
      booking.termsAcceptedAt
        ? `Agreed to version ${booking.termsVersion} on ${agreedAt.format(new Date(booking.termsAcceptedAt))}`
        : null,
    ],
  ];

  return (
    <div className={styles.bookingDetails}>
      <dl>
        {items
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <ul aria-label="Price breakdown">
        {booking.priceLines.map((line, index) => (
          <li key={index}>
            <span>{line.label}</span>
            <span className={styles.mono}>
              {line.amountJpy === null
                ? line.minAmountJpy
                  ? `from ${yen(line.minAmountJpy)}`
                  : "on request"
                : line.amountJpy === 0
                  ? "Free"
                  : yen(line.amountJpy)}
            </span>
          </li>
        ))}
        <li className={styles.bookingTotal}>
          <span>{booking.finalTotalJpy !== null ? "Final price" : booking.quoteRequired ? "Estimated from" : "Total"}</span>
          <span className={styles.mono}>{yen(booking.finalTotalJpy ?? booking.totalJpy)}</span>
        </li>
      </ul>
    </div>
  );
}
