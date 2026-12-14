"use client";

import { useEffect, useState } from "react";
import { countryCodes, countrySuggestions } from "@/lib/options";
import { createBooking, type BookingReceipt, type BookingRequest, type TripType } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/client";
import { paymentLabel, placeName, surchargeBadge, windowText, yen } from "@/lib/api/format";
import {
  requestQuote,
  requestRentalQuote,
  type PaymentMethod,
  type Quote,
  type ReservationOptions,
  type VehicleClass,
  type VehicleType,
} from "@/lib/api/reservation";
import {
  ESTIMATE_NOTE,
  LUGGAGE_GUIDE,
  LUGGAGE_SIZES,
  OVERSIZED_EXAMPLES,
  PET_PICKUP_TIME_HINT,
  PET_POLICY,
  PET_SUMMARY,
  PICKUP_TIME_HINT,
  TERMS,
  TERMS_VERSION,
  type LuggageSize,
} from "@/lib/content";
import { isInTimeWindow } from "@/lib/priceText";
import InfoTip from "./InfoTip";
import PolicyLink from "./PolicyLink";
import TicketPreview, { type QuoteState } from "./TicketPreview";

interface AgeGroups {
  adults: boolean;
  infants: boolean;
  children: boolean;
}

export type Direction = "from-airport" | "to-airport";

/** Pieces per luggage size: up to this many can be chosen in each box. */
const MAX_PER_SIZE = 10;

/** "L=1, M=2" (sizes with none are left out), as staff read it in the Bookings Queue. */
function luggageText(counts: Record<LuggageSize, number>): string {
  const parts = LUGGAGE_SIZES.filter((s) => counts[s.key] > 0).map((s) => `${s.code}=${counts[s.key]}`);
  return parts.length > 0 ? parts.join(", ") : "No luggage";
}

/** A car type tied to an airport (Alphard 4.0 Haneda / Narita) is only for trips from or to that airport. */
const forAirport = (vehicle: VehicleType, airportId: string) => vehicle.airportId === null || vehicle.airportId === airportId;

interface FormState {
  salutation: string;
  fullName: string;
  bookingFor: "yes" | "no";
  bookerName: string;
  pickupDate: string;
  pickupTime: string;
  /** airport: a transfer from or to an airport. other: a car rental for any trip (FT-4). */
  tripType: TripType;
  direction: Direction;
  airportId: string;
  serviceRegionId: string;
  /** Airport trips: the city-side address. Car rentals: the pick-up address. */
  address: string;
  terminal: string;
  /** Car rentals only. */
  dropoffAddress: string;
  vehicleClassId: string;
  countryOrigin: string;
  hasFlightCode: "yes" | "no";
  flightCode: string;
  passengers: string;
  luggage: Record<LuggageSize, number>;
  oversizedLuggage: string;
  ageGroups: AgeGroups;
  vehicleTypeId: string;
  paymentMethodId: string;
  /** add-on id → quantity */
  addOns: Record<string, number>;
  email: string;
  countryCode: string;
  phone: string;
  timesUsed: string;
  additionalRequests: string;
  petInfo: string;
  acceptTerms: boolean;
}

const initialState = (options: ReservationOptions): FormState => ({
  salutation: "",
  fullName: "",
  bookingFor: "yes",
  bookerName: "",
  pickupDate: "",
  pickupTime: "14:30",
  tripType: "airport",
  direction: "from-airport",
  airportId: options.airports[0]?.id ?? "",
  serviceRegionId: "",
  address: "",
  terminal: "",
  dropoffAddress: "",
  vehicleClassId: options.vehicleClasses[0]?.id ?? "",
  countryOrigin: "",
  hasFlightCode: "yes",
  flightCode: "",
  passengers: "",
  luggage: { large: 0, medium: 0, small: 0 },
  oversizedLuggage: "",
  ageGroups: { adults: true, infants: false, children: false },
  vehicleTypeId: options.vehicleTypes.find((v) => forAirport(v, options.airports[0]?.id ?? ""))?.id ?? "",
  paymentMethodId: options.paymentMethods[0]?.id ?? "",
  addOns: {},
  email: "",
  countryCode: "",
  phone: "",
  timesUsed: "First time",
  additionalRequests: "",
  petInfo: "",
  acceptTerms: false,
});

const timesUsedOptions = ["First time", "Second time", "Third time", "More than three"];

const QUOTE_DEBOUNCE_MS = 300;

export default function ReservationForm({ options }: { options: ReservationOptions }) {
  const [form, setForm] = useState<FormState>(() => initialState(options));
  const [quote, setQuote] = useState<QuoteState>({ status: "idle" });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // True after the server said no car is free at that time: the customer may join the waiting list.
  const [canWaitlist, setCanWaitlist] = useState(false);
  // Set once the booking is saved: the form is replaced by the confirmation.
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function toggleAgeGroup(key: keyof AgeGroups) {
    setForm((prev) => ({ ...prev, ageGroups: { ...prev.ageGroups, [key]: !prev.ageGroups[key] } }));
  }

  function setLuggage(size: LuggageSize, count: number) {
    setForm((prev) => ({ ...prev, luggage: { ...prev.luggage, [size]: count } }));
  }

  function setAddOn(id: string, quantity: number) {
    setForm((prev) => ({ ...prev, addOns: { ...prev.addOns, [id]: quantity } }));
  }

  const rental = form.tripType === "other";
  // On a late-night pickup there is no Standard car and no Cash on arrival (UAT feedback 4). A choice the
  // pick-up time rules out counts as not chosen, so the customer picks another; going back to a time that
  // allows it brings the choice back.
  const lateNight =
    options.lateNight &&
    form.pickupTime &&
    isInTimeWindow(form.pickupTime, options.lateNight.startsAt, options.lateNight.endsAt)
      ? options.lateNight
      : null;
  const carAllowed = (car: VehicleType | VehicleClass) => !lateNight || car.allowsLateNight;
  const paymentAllowed = (method: PaymentMethod) => !lateNight || method.kind !== "cash";
  const selectedVehicle = options.vehicleTypes.find((v) => v.id === form.vehicleTypeId && carAllowed(v));
  const selectedClass = options.vehicleClasses.find((c) => c.id === form.vehicleClassId && carAllowed(c));
  const selectedPayment = options.paymentMethods.find((p) => p.id === form.paymentMethodId && paymentAllowed(p));
  const vehicleTypeId = selectedVehicle?.id ?? "";
  const vehicleClassId = selectedClass?.id ?? "";
  const paymentMethodId = selectedPayment?.id ?? "";
  const blockedCar = (rental ? options.vehicleClasses : options.vehicleTypes).find((car) => !carAllowed(car));
  const blockedPayment = options.paymentMethods.find((method) => !paymentAllowed(method));
  const lateNightNote = (name: string) =>
    lateNight && `${name} isn't available for late-night pickups (${windowText(lateNight.startsAt, lateNight.endsAt)}).`;

  // Live price: re-quote whenever a price-relevant field changes. Debounced, and a newer request
  // cancels the older one so a slow response can never overwrite a fresher price.
  const { tripType, airportId, serviceRegionId } = form;
  const { pickupDate, pickupTime } = form;
  const addOnsKey = JSON.stringify(form.addOns);
  useEffect(() => {
    const rental = tripType === "other";
    const ready = rental
      ? vehicleClassId && paymentMethodId && pickupDate && pickupTime
      : airportId && serviceRegionId && vehicleTypeId && paymentMethodId && pickupDate && pickupTime;
    if (!ready) {
      setQuote({ status: "idle" });
      return;
    }
    const addOns = Object.entries(JSON.parse(addOnsKey) as Record<string, number>)
      .filter(([, quantity]) => quantity > 0)
      .map(([addOnId, quantity]) => ({ addOnId, quantity }));

    const controller = new AbortController();
    const timer = setTimeout(() => {
      // Keep showing the last price (dimmed) while the new one loads, instead of flashing empty.
      setQuote((prev) => ({
        status: "loading",
        previous: prev.status === "ready" ? prev.quote : prev.status === "loading" ? prev.previous : undefined,
      }));
      (rental
        ? requestRentalQuote(
            { vehicleClassId, paymentMethodId, pickupDate, pickupTime, addOns },
            controller.signal,
          )
        : requestQuote(
            { airportId, serviceRegionId, vehicleTypeId, paymentMethodId, pickupDate, pickupTime, addOns },
            controller.signal,
          )
      )
        .then((result: Quote) => setQuote({ status: "ready", quote: result }))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setQuote({ status: "error", message: error instanceof Error ? error.message : "Couldn't get a price" });
        });
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    tripType,
    airportId,
    serviceRegionId,
    vehicleTypeId,
    vehicleClassId,
    paymentMethodId,
    pickupDate,
    pickupTime,
    addOnsKey,
  ]);

  // Saves the booking. The server recalculates the price and holds a car for the pickup time;
  // if none is free it says so, and the customer can pick another time or car type.
  // With `joinWaitlist`, a request for a time with no free car is saved on the waiting list instead.
  async function submitBooking(joinWaitlist: boolean) {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    setCanWaitlist(false);
    try {
      // Airport trips and car rentals send different trip fields (FT-4).
      const trip: Pick<
        BookingRequest,
        | "tripType"
        | "airportId"
        | "serviceRegionId"
        | "vehicleTypeId"
        | "direction"
        | "vehicleClassId"
        | "dropoffAddress"
        | "terminal"
        | "flightCode"
      > =
        form.tripType === "airport"
          ? {
              tripType: "airport",
              airportId: form.airportId,
              serviceRegionId: form.serviceRegionId,
              vehicleTypeId,
              direction: form.direction === "from-airport" ? "from_airport" : "to_airport",
              terminal: form.terminal.trim() || null,
              flightCode: form.hasFlightCode === "yes" ? form.flightCode.trim() || null : null,
            }
          : {
              tripType: "other",
              vehicleClassId,
              dropoffAddress: form.dropoffAddress,
              terminal: null,
              flightCode: null,
            };
      const saved = await createBooking({
        ...trip,
        paymentMethodId,
        pickupDate: form.pickupDate,
        pickupTime: form.pickupTime,
        addOns: Object.entries(form.addOns)
          .filter(([, quantity]) => quantity > 0)
          .map(([addOnId, quantity]) => ({ addOnId, quantity })),
        address: form.address,
        salutation: form.salutation,
        passengerName: form.fullName,
        bookerName: form.bookingFor === "no" ? form.bookerName.trim() || null : null,
        countryOrigin: form.countryOrigin,
        passengers: form.passengers,
        luggage: luggageText(form.luggage),
        oversizedLuggage: form.oversizedLuggage.trim() || null,
        ageAdults: form.ageGroups.adults,
        ageInfants: form.ageGroups.infants,
        ageChildren: form.ageGroups.children,
        email: form.email,
        phoneCountryCode: form.countryCode,
        phone: form.phone,
        timesUsed: form.timesUsed || null,
        additionalRequests: form.additionalRequests.trim() || null,
        petInfo: form.petInfo.trim() || null,
        acceptTerms: form.acceptTerms,
        termsVersion: TERMS_VERSION,
        joinWaitlist,
      });
      setReceipt(saved);
      window.scrollTo(0, 0);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "We couldn't save your reservation. Please try again.");
      // 409 = no car of that type is free at that time.
      setCanWaitlist(error instanceof ApiError && error.status === 409);
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitBooking(false);
  }

  // The button sits outside the normal submit, so the browser's required-field check is run by hand.
  function joinWaitlist(e: React.MouseEvent<HTMLButtonElement>) {
    if (e.currentTarget.form?.reportValidity()) void submitBooking(true);
  }

  function startAnother() {
    setForm(initialState(options));
    setReceipt(null);
    setSubmitError(null);
    setCanWaitlist(false);
  }

  const airport = options.airports.find((a) => a.id === form.airportId);
  const region = options.serviceRegions.find((r) => r.id === form.serviceRegionId);
  // Only areas with a route (an active fare) from the chosen airport can be priced.
  const areas = options.serviceRegions.filter((r) => r.airportIds.includes(form.airportId));
  const wards = areas.filter((r) => r.inside23Wards);
  const otherAreas = areas.filter((r) => !r.inside23Wards);

  function changeAirport(id: string) {
    setForm((prev) => {
      const regionStillServed = options.serviceRegions.some(
        (r) => r.id === prev.serviceRegionId && r.airportIds.includes(id),
      );
      // A car type for the other airport becomes the same car for this one (Alphard 4.0 Haneda ⇄ Narita).
      const vehicle = options.vehicleTypes.find((v) => v.id === prev.vehicleTypeId);
      const vehicleTypeId =
        !vehicle || forAirport(vehicle, id)
          ? prev.vehicleTypeId
          : (options.vehicleTypes.find((v) => v.vehicleClassId === vehicle.vehicleClassId && forAirport(v, id))?.id ?? "");
      return {
        ...prev,
        airportId: id,
        serviceRegionId: regionStillServed ? prev.serviceRegionId : "",
        vehicleTypeId,
      };
    });
  }
  const fromAirport = form.direction === "from-airport";
  const terminalLabel = fromAirport ? "Arrival terminal" : "Departure terminal";
  const luggageSummary = luggageText(form.luggage);
  const flightCode = !rental && form.hasFlightCode === "yes" ? form.flightCode.trim() : "";
  const airportWithTerminal = [airport?.name, form.terminal.trim()].filter(Boolean).join(", ");
  // Pets need longer at the airport (quarantine, customs). That advice sits under Pet information (UAT
  // feedback 4) and replaces the standard 1–1.5 h after landing, so the two hints never disagree.
  const petHint = !rental && fromAirport && form.petInfo.trim() !== "";
  const pickupHint = !rental && fromAirport && !petHint ? PICKUP_TIME_HINT : null;
  // What the confirmation and the ticket show for each end of the trip.
  const pickupPlace = rental ? form.address : fromAirport ? airportWithTerminal : form.address;
  const dropoffPlace = rental ? form.dropoffAddress : fromAirport ? form.address : airportWithTerminal;
  const routeLabel = rental
    ? `${placeName(form.address)} → ${placeName(form.dropoffAddress)}`
    : `${fromAirport ? airport?.name : region?.name} → ${fromAirport ? region?.name : airport?.name}`;

  function changeTripType(next: TripType) {
    setForm((prev) => ({ ...prev, tripType: next }));
  }

  // The ↔ button (FT-4): airport trips flip direction; car rentals swap the two addresses.
  function swapPickupAndDropoff() {
    setForm((prev) =>
      prev.tripType === "airport"
        ? { ...prev, direction: prev.direction === "from-airport" ? "to-airport" : "from-airport" }
        : { ...prev, address: prev.dropoffAddress, dropoffAddress: prev.address },
    );
  }

  // The airport side (airport + terminal) and the city side (area + address) of an airport trip. Which
  // one is the pick-up depends on the direction.
  const airportSide = (
    <div className="grid-2">
      <div className="field">
        <label htmlFor="airportId">
          Airport <span className="req">*</span>
        </label>
        <select id="airportId" required value={form.airportId} onChange={(e) => changeAirport(e.target.value)}>
          {options.airports.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.code})
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="terminal">
          {terminalLabel} <span className="hint">— optional</span>
        </label>
        <input
          type="text"
          id="terminal"
          placeholder="e.g. Terminal 3"
          maxLength={40}
          value={form.terminal}
          onChange={(e) => update("terminal", e.target.value)}
        />
      </div>
    </div>
  );
  const citySide = (
    <div className="grid-2">
      <div className="field">
        <label htmlFor="serviceRegionId">
          {fromAirport ? "Drop-off area" : "Pick-up area"} <span className="req">*</span>
        </label>
        <select
          id="serviceRegionId"
          required
          value={form.serviceRegionId}
          onChange={(e) => update("serviceRegionId", e.target.value)}
        >
          <option value="" disabled>
            Select ward or city
          </option>
          {wards.length > 0 && (
            <optgroup label="Tokyo 23 wards">
              {wards.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          )}
          {otherAreas.length > 0 && (
            <optgroup label="Other areas">
              {otherAreas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="field">
        <label htmlFor="address">
          {fromAirport ? "Drop-off address" : "Pick-up address"} <span className="req">*</span>
        </label>
        <input
          type="text"
          id="address"
          placeholder="Hotel or building name and full address"
          required
          value={form.address}
          onChange={(e) => update("address", e.target.value)}
        />
      </div>
    </div>
  );
  const rentalPickup = (
    <div className="field">
      <label htmlFor="address">
        Pick-up address <span className="req">*</span>
      </label>
      <input
        type="text"
        id="address"
        placeholder="Hotel or building name and full address"
        required
        maxLength={300}
        value={form.address}
        onChange={(e) => update("address", e.target.value)}
      />
    </div>
  );
  const rentalDropoff = (
    <div className="field">
      <label htmlFor="dropoffAddress">
        Drop-off address <span className="req">*</span>
      </label>
      <input
        type="text"
        id="dropoffAddress"
        placeholder="Hotel or building name and full address"
        required
        maxLength={300}
        value={form.dropoffAddress}
        onChange={(e) => update("dropoffAddress", e.target.value)}
      />
    </div>
  );

  return (
    <div className="layout">
      <main>
        {receipt && (
          <section className="card booking-done" role="status">
            <div className="booking-done-label">
              {receipt.status === "waitlisted" ? "You're on the waiting list" : "Reservation received"}
            </div>
            <h2>Thank you, {form.salutation} {form.fullName.trim()}</h2>
            <p>
              Your booking number is <strong className="booking-ref">{receipt.reference}</strong>. Please keep it for
              any questions about this trip.
            </p>
            <dl className="booking-summary">
              <div>
                <dt>Pick-up</dt>
                <dd>
                  {receipt.pickupDate} · {receipt.pickupTime} (Japan time)
                </dd>
              </div>
              <div>
                <dt>Route</dt>
                <dd>{routeLabel}</dd>
              </div>
              <div className="wide">
                <dt>{!rental && fromAirport ? "Pick-up point" : "Pick-up address"}</dt>
                <dd>{pickupPlace}</dd>
              </div>
              <div className="wide">
                <dt>{!rental && !fromAirport ? "Drop-off point" : "Drop-off address"}</dt>
                <dd>{dropoffPlace}</dd>
              </div>
              {flightCode && (
                <div>
                  <dt>Flight</dt>
                  <dd>{flightCode}</dd>
                </div>
              )}
              <div>
                <dt>Vehicle</dt>
                <dd>{receipt.vehicleLabel}</dd>
              </div>
              <div>
                <dt>Passengers &amp; luggage</dt>
                <dd>
                  {form.passengers} · {luggageSummary}
                </dd>
              </div>
              {form.oversizedLuggage.trim() && (
                <div>
                  <dt>Oversized luggage</dt>
                  <dd>{form.oversizedLuggage.trim()}</dd>
                </div>
              )}
              {rental ? (
                <div className="wide">
                  <dt>Price</dt>
                  <dd>
                    Quoted by our staff · {receipt.paymentLabel}
                    <span className="dd-note">We&apos;ll email you the rental price to confirm your booking.</span>
                  </dd>
                </div>
              ) : (
                <div className="wide">
                  <dt>{receipt.quoteRequired ? "Estimated from" : "Estimated total"}</dt>
                  <dd>
                    {yen(receipt.totalJpy)} · {receipt.paymentLabel}
                    <span className="dd-note">{ESTIMATE_NOTE}</span>
                  </dd>
                </div>
              )}
            </dl>
            {receipt.status === "waitlisted" ? (
              <p>
                <strong>What happens next:</strong> no car of this type is free at that time, so nothing is held for
                you yet. If one becomes available, our staff will contact you at {form.email} to confirm. If you
                need a guaranteed pickup, please make another reservation for a different time or car type.
              </p>
            ) : (
              <p>
                <strong>What happens next:</strong> a car is now held for your pick-up time. Our staff will review
                your reservation and confirm it
                {receipt.quoteRequired ? ", including the final price," : ""} using the contact details you gave us
                ({form.email}).
              </p>
            )}
            {receipt.emailCopy && <p>We&apos;ve emailed a copy to {form.email}.</p>}
            <button type="button" className="submit-btn" onClick={startAnother}>
              Make another reservation
            </button>
          </section>
        )}

        <form id="resForm" onSubmit={handleSubmit} hidden={receipt !== null}>
          {/* 01 Trip details */}
          <section className="card">
            <div className="card-head">
              <span className="step-no">01</span>
              <h2>Trip details</h2>
            </div>

            <div className="grid-4">
              <div className="field">
                <label htmlFor="salutation">
                  Salutation <span className="req">*</span>
                </label>
                <select
                  id="salutation"
                  required
                  value={form.salutation}
                  onChange={(e) => update("salutation", e.target.value)}
                >
                  <option value="" disabled>
                    Select
                  </option>
                  <option>Mr.</option>
                  <option>Mrs.</option>
                  <option>Ms.</option>
                </select>
              </div>
              <div className="field span-3">
                <label htmlFor="fullName">
                  Passenger name <span className="req">*</span>
                </label>
                <input
                  type="text"
                  id="fullName"
                  placeholder="As shown on passport"
                  required
                  value={form.fullName}
                  onChange={(e) => update("fullName", e.target.value)}
                />
              </div>
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <label>
                Booking for yourself? <span className="req">*</span>
              </label>
              <div className="segmented">
                <input
                  type="radio"
                  name="bookingFor"
                  id="bfYes"
                  checked={form.bookingFor === "yes"}
                  onChange={() => update("bookingFor", "yes")}
                />
                <label htmlFor="bfYes">Yes, it&apos;s me</label>
                <input
                  type="radio"
                  name="bookingFor"
                  id="bfNo"
                  checked={form.bookingFor === "no"}
                  onChange={() => update("bookingFor", "no")}
                />
                <label htmlFor="bfNo">No, for someone else</label>
              </div>
              {form.bookingFor === "no" && (
                <div className="conditional">
                  <div className="field">
                    <label htmlFor="bookerName">
                      Your name (person booking) <span className="req">*</span>
                    </label>
                    <input
                      type="text"
                      id="bookerName"
                      placeholder="Your full name"
                      value={form.bookerName}
                      onChange={(e) => update("bookerName", e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid-2" style={{ marginTop: 18 }}>
              <div className="field">
                <label htmlFor="pickupDate">
                  Pick-up date <span className="req">*</span>
                </label>
                <input
                  type="date"
                  id="pickupDate"
                  required
                  value={form.pickupDate}
                  onChange={(e) => update("pickupDate", e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pickupTime">
                  Pick-up time (Japan time) <span className="req">*</span>
                </label>
                <input
                  type="time"
                  id="pickupTime"
                  required
                  value={form.pickupTime}
                  onChange={(e) => update("pickupTime", e.target.value)}
                />
                {pickupHint && <p className="field-hint">{pickupHint}</p>}
              </div>
            </div>

            <div className="grid-2" style={{ marginTop: 18 }}>
              <div className="field">
                <label htmlFor="tripType">
                  Trip <span className="req">*</span>
                </label>
                <select id="tripType" value={form.tripType} onChange={(e) => changeTripType(e.target.value as TripType)}>
                  <option value="airport">Airport Pickup</option>
                  <option value="other">Others</option>
                </select>
              </div>
            </div>

            <div className="route-box">
              <div className="route-leg">
                <span className="route-leg-title">Pick-up</span>
                {rental ? rentalPickup : fromAirport ? airportSide : citySide}
              </div>
              <div className="route-swap">
                <button
                  type="button"
                  className="swap-btn"
                  onClick={swapPickupAndDropoff}
                  aria-label="Swap pick-up and drop-off"
                  title="Swap pick-up and drop-off"
                >
                  <span aria-hidden="true">↔</span> Swap
                </button>
              </div>
              <div className="route-leg">
                <span className="route-leg-title">Drop-off</span>
                {rental ? rentalDropoff : fromAirport ? citySide : airportSide}
              </div>
            </div>

            <div className="grid-2" style={{ marginTop: 18 }}>
              <div className="field">
                <label htmlFor="countryOrigin">
                  Country of origin <span className="req">*</span>
                </label>
                <input
                  type="text"
                  id="countryOrigin"
                  list="countryList"
                  placeholder="Start typing…"
                  required
                  value={form.countryOrigin}
                  onChange={(e) => update("countryOrigin", e.target.value)}
                />
                <datalist id="countryList">
                  {countrySuggestions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              {!rental && (
              <div className="field">
                <label>
                  Do you have a flight code? <span className="req">*</span>
                </label>
                <div className="segmented">
                  <input
                    type="radio"
                    name="hasFlight"
                    id="fcYes"
                    checked={form.hasFlightCode === "yes"}
                    onChange={() => update("hasFlightCode", "yes")}
                  />
                  <label htmlFor="fcYes">Yes</label>
                  <input
                    type="radio"
                    name="hasFlight"
                    id="fcNo"
                    checked={form.hasFlightCode === "no"}
                    onChange={() => update("hasFlightCode", "no")}
                  />
                  <label htmlFor="fcNo">No</label>
                </div>
              </div>
              )}
            </div>

            {!rental && form.hasFlightCode === "yes" && (
              <div className="conditional">
                <div className="field">
                  <label htmlFor="flightCode">Flight code</label>
                  <input
                    type="text"
                    id="flightCode"
                    placeholder="e.g. JL11"
                    value={form.flightCode}
                    onChange={(e) => update("flightCode", e.target.value)}
                  />
                </div>
              </div>
            )}
          </section>

          {/* 02 Passengers & luggage */}
          <section className="card">
            <div className="card-head">
              <span className="step-no">02</span>
              <h2>Passengers &amp; luggage</h2>
            </div>

            <div className="field">
              <label htmlFor="passengers">
                Passengers <span className="req">*</span>
              </label>
              <input
                type="text"
                id="passengers"
                placeholder="e.g. 1 adult, 2 children"
                required
                value={form.passengers}
                onChange={(e) => update("passengers", e.target.value)}
              />
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <div className="label-row">
                <span className="group-label">Suitcases</span>
                <PolicyLink policy={LUGGAGE_GUIDE}>Luggage size guide</PolicyLink>
              </div>
              <div className="grid-3">
                {LUGGAGE_SIZES.map((size) => (
                  <div className="field" key={size.key}>
                    <div className="label-row">
                      <label htmlFor={`luggage-${size.key}`}>{size.label}</label>
                      <InfoTip label={`${size.label} suitcase size`}>
                        {size.label} ({size.code}): {size.size}
                      </InfoTip>
                    </div>
                    <select
                      id={`luggage-${size.key}`}
                      value={form.luggage[size.key]}
                      onChange={(e) => setLuggage(size.key, Number(e.target.value))}
                    >
                      {Array.from({ length: MAX_PER_SIZE + 1 }, (_, n) => (
                        <option key={n} value={n}>
                          {n === 0 ? "None" : n}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <label htmlFor="oversizedLuggage">
                Oversized luggage <span className="hint">— optional</span>
              </label>
              <input
                type="text"
                id="oversizedLuggage"
                placeholder="e.g. 1 golf bag, about 125 cm"
                maxLength={500}
                value={form.oversizedLuggage}
                onChange={(e) => update("oversizedLuggage", e.target.value)}
              />
              <p className="field-hint">
                {OVERSIZED_EXAMPLES}, and other bulky items. Our staff will check that your car can carry them, and
                suggest a larger or additional vehicle if needed.
              </p>
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <label>
                Ages travelling <span className="hint">— select all that apply</span>
              </label>
              <div className="pill-group">
                <div className="pill">
                  <input
                    type="checkbox"
                    id="ageAdults"
                    checked={form.ageGroups.adults}
                    onChange={() => toggleAgeGroup("adults")}
                  />
                  <label htmlFor="ageAdults">All adults</label>
                </div>
                <div className="pill">
                  <input
                    type="checkbox"
                    id="ageInfants"
                    checked={form.ageGroups.infants}
                    onChange={() => toggleAgeGroup("infants")}
                  />
                  <label htmlFor="ageInfants">Infant(s), 0–2</label>
                </div>
                <div className="pill">
                  <input
                    type="checkbox"
                    id="ageChildren"
                    checked={form.ageGroups.children}
                    onChange={() => toggleAgeGroup("children")}
                  />
                  <label htmlFor="ageChildren">Child(ren), 2–12</label>
                </div>
              </div>
            </div>
          </section>

          {/* 03 Vehicle & payment */}
          <section className="card">
            <div className="card-head">
              <span className="step-no">03</span>
              <h2>Vehicle &amp; payment</h2>
            </div>

            <div className="field">
              <label>
                Requested car type <span className="req">*</span>
              </label>
              <div className="car-options">
                {rental &&
                  options.vehicleClasses.map((vehicleClass) => (
                    <div className="car-card" key={vehicleClass.id}>
                      <input
                        type="radio"
                        name="vehicleType"
                        required
                        id={`vc-${vehicleClass.code}`}
                        checked={vehicleClassId === vehicleClass.id}
                        disabled={!carAllowed(vehicleClass)}
                        onChange={() => update("vehicleClassId", vehicleClass.id)}
                      />
                      <label htmlFor={`vc-${vehicleClass.code}`}>
                        <span className="name">{vehicleClass.name}</span>
                        <span className="surcharge">Price on request</span>
                      </label>
                    </div>
                  ))}
                {!rental && options.vehicleTypes.map((vehicle) => {
                  const badge = surchargeBadge(vehicle.surchargeJpy);
                  return (
                    <div className="car-card" key={vehicle.id}>
                      <input
                        type="radio"
                        name="vehicleType"
                        required
                        id={`vt-${vehicle.code}`}
                        checked={vehicleTypeId === vehicle.id}
                        disabled={!forAirport(vehicle, form.airportId) || !carAllowed(vehicle)}
                        onChange={() => update("vehicleTypeId", vehicle.id)}
                      />
                      <label htmlFor={`vt-${vehicle.code}`}>
                        <span className="name">{vehicle.name}</span>
                        {vehicle.note && <span className="note">{vehicle.note}</span>}
                        {badge && <span className="surcharge">{badge}</span>}
                      </label>
                    </div>
                  );
                })}
              </div>
              {blockedCar && <p className="field-hint">{lateNightNote(blockedCar.name)}</p>}
            </div>

            <div className="field" style={{ marginTop: 22 }}>
              <label>
                Payment method <span className="req">*</span>
              </label>
              <div className="pill-group">
                {options.paymentMethods.map((method) => (
                  <div className="pill" key={method.id}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      required
                      id={`pm-${method.code}`}
                      checked={paymentMethodId === method.id}
                      disabled={!paymentAllowed(method)}
                      onChange={() => update("paymentMethodId", method.id)}
                    />
                    <label htmlFor={`pm-${method.code}`}>{paymentLabel(method)}</label>
                  </div>
                ))}
              </div>
              {blockedPayment && <p className="field-hint">{lateNightNote(blockedPayment.label)}</p>}
            </div>
          </section>

          {/* 04 Contact & extras */}
          <section className="card">
            <div className="card-head">
              <span className="step-no">04</span>
              <h2>Contact &amp; extras</h2>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="email">
                  Email <span className="req">*</span>
                </label>
                <input
                  type="email"
                  id="email"
                  placeholder="you@example.com"
                  required
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                />
              </div>
              <div className="field">
                <label>
                  Phone number <span className="req">*</span>
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 10 }}>
                  <select
                    aria-label="Country code"
                    required
                    value={form.countryCode}
                    onChange={(e) => update("countryCode", e.target.value)}
                  >
                    <option value="" disabled>
                      Code
                    </option>
                    {countryCodes.map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    placeholder="12345678"
                    required
                    value={form.phone}
                    onChange={(e) => update("phone", e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <label>Times you&apos;ve used our service</label>
              <div className="pill-group">
                {timesUsedOptions.map((t, i) => (
                  <div className="pill" key={t}>
                    <input
                      type="radio"
                      name="timesUsed"
                      id={`tu${i + 1}`}
                      checked={form.timesUsed === t}
                      onChange={() => update("timesUsed", t)}
                    />
                    <label htmlFor={`tu${i + 1}`}>{t}</label>
                  </div>
                ))}
              </div>
            </div>

            {options.addOns.length > 0 && (
              <div className="field" style={{ marginTop: 18 }}>
                <label>
                  Extras <span className="hint">— optional</span>
                </label>
                <div className="pill-group">
                  {options.addOns.map((addOn) => {
                    const quantity = form.addOns[addOn.id] ?? 0;
                    const price = `+${yen(addOn.priceJpy)}`;
                    if (addOn.maxQuantity > 1) {
                      return (
                        <div className="addon-qty" key={addOn.id}>
                          <label htmlFor={`ao-${addOn.code}`}>
                            {addOn.label}
                            <span className="addon-price">
                              {addOn.freeQuantity === 0
                                ? `${price} each`
                                : `${addOn.freeQuantity === 1 ? "First one" : `First ${addOn.freeQuantity}`} free, then ${price} each`}
                            </span>
                          </label>
                          <select
                            id={`ao-${addOn.code}`}
                            value={quantity}
                            onChange={(e) => setAddOn(addOn.id, Number(e.target.value))}
                          >
                            {Array.from({ length: addOn.maxQuantity + 1 }, (_, n) => (
                              <option key={n} value={n}>
                                {n === 0 ? "None" : n}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                    return (
                      <div className="pill" key={addOn.id}>
                        <input
                          type="checkbox"
                          id={`ao-${addOn.code}`}
                          checked={quantity > 0}
                          onChange={(e) => setAddOn(addOn.id, e.target.checked ? 1 : 0)}
                        />
                        <label htmlFor={`ao-${addOn.code}`}>
                          {addOn.label} ({price})
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid-2" style={{ marginTop: 18 }}>
              <div className="field">
                <label htmlFor="additionalRequests">Other requests</label>
                <textarea
                  id="additionalRequests"
                  placeholder="Anything else our driver should know?"
                  value={form.additionalRequests}
                  onChange={(e) => update("additionalRequests", e.target.value)}
                />
              </div>
              <div className="field">
                <div className="label-row">
                  <label htmlFor="petInfo">Pet information</label>
                  <InfoTip label="About travelling with pets">{PET_SUMMARY}</InfoTip>
                  <PolicyLink policy={PET_POLICY}>Pet policy</PolicyLink>
                </div>
                <textarea
                  id="petInfo"
                  placeholder="Breed, approximate weight, and carrier or kennel dimensions"
                  value={form.petInfo}
                  onChange={(e) => update("petInfo", e.target.value)}
                />
                {petHint && <p className="field-hint">{PET_PICKUP_TIME_HINT}</p>}
              </div>
            </div>
          </section>

          {/* 05 Terms & Conditions */}
          <section className="card">
            <div className="card-head">
              <span className="step-no">05</span>
              <h2>Terms &amp; Conditions</h2>
            </div>
            <ol className="terms-list">
              {TERMS.map((term) => (
                <li key={term.title}>
                  <strong>{term.title}:</strong> {term.text}
                </li>
              ))}
            </ol>
            <div className="terms-agree">
              <input
                type="checkbox"
                id="acceptTerms"
                required
                checked={form.acceptTerms}
                onChange={(e) => update("acceptTerms", e.target.checked)}
              />
              <label htmlFor="acceptTerms">
                I have read and agree to these Terms &amp; Conditions. <span className="req">*</span>
              </label>
            </div>
          </section>

          <div className="submit-row">
            <button type="submit" className="submit-btn" disabled={submitting || !form.acceptTerms}>
              {submitting ? "Saving your reservation…" : "Confirm reservation"}
            </button>
            <p className="form-footnote">
              {form.acceptTerms
                ? "*Please complete all required fields before submitting."
                : "Please agree to the Terms & Conditions to confirm your reservation."}
            </p>
          </div>
          {submitError && (
            <div className="submit-error" role="alert">
              <p>{submitError}</p>
              {canWaitlist && (
                <button type="button" className="waitlist-btn" onClick={joinWaitlist} disabled={submitting}>
                  Join the waiting list for this time
                </button>
              )}
            </div>
          )}
        </form>
      </main>

      <TicketPreview
        salutation={form.salutation}
        fullName={form.fullName}
        origin={rental ? placeName(form.address) || undefined : fromAirport ? airport?.name : region?.name}
        destination={rental ? placeName(form.dropoffAddress) || undefined : fromAirport ? region?.name : airport?.name}
        rental={rental}
        pickupDate={form.pickupDate}
        pickupTime={form.pickupTime}
        hasFlightCode={form.hasFlightCode}
        flightCode={form.flightCode}
        terminal={form.terminal}
        passengers={form.passengers}
        luggage={luggageSummary === "No luggage" ? "" : luggageSummary}
        vehicleLabel={rental ? selectedClass?.name : selectedVehicle?.label}
        paymentLabel={selectedPayment?.label}
        quote={quote}
      />
    </div>
  );
}
