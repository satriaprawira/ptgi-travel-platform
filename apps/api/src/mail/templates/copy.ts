/**
 * All fixed wording of the booking emails, from the client's "Email Template Draft v2". Change a sentence
 * here and every email that uses it follows. Since v2, the office address follows the website's Head Office
 * and the add-on label is "Additional Services" (booking-lines.ts).
 *
 * ESTIMATE_NOTE, the company details and the WhatsApp number also appear in apps/web/lib/content.ts: the
 * two apps share no package, so keep them in sync.
 */
export const ORG = {
  name: 'Goal International',
  company: 'Goal International Co., Ltd',
  site: 'PickupAirportOnline',
  email: 'info@pickupairport.online',
  office: 'Kugahara 3-13-4 Kugahara, Ota-ku, Tokyo 146-0085',
  whatsapp: '+81 70 3258 0333',
  whatsappShortUrl: 'https://wa.me/817032580333',
  whatsappUrl: `https://wa.me/817032580333?text=${encodeURIComponent("Hello Goal International, I'd like to ask about a reservation.")}`,
} as const;

export const STAFF = {
  subjectLead: 'REQUEST OF QUOTATION got a new submission',
  label: 'New booking',
  intro: `A site visitor just submitted your form REQUEST OF QUOTATION on ${ORG.site}.`,
  viewSubmission: 'View Submission',
  newRequest: 'New request',
  waitingList: 'Waiting list',
  quoteNeeded: 'Quote needed',
  enterFinalPrice: 'Enter the final price when you confirm.',
  footer: `Sent by the ${ORG.site} booking system. Reply to this email to answer the customer.`,
} as const;

export const RECEIVED = {
  subject: 'Reservation received',
  waitlistSubject: "You're on the waiting list",
  numberBefore: 'Your booking number is ',
  numberAfter: '. Please keep it for any questions about this trip.',
  estimateNote:
    'This is an estimate. The final amount may include additional charges, such as late arrival without notice (¥3,000 per 30 minutes).',
  quotedByStaff: 'Quoted by our staff',
  nextTitle: 'What happens next',
  nextHeld: 'A car is held for your pick-up time. Our staff will review your reservation and email you to confirm it',
  nextHeldQuote: ', with the final price',
  nextWaitlist:
    "No car of this type is free at that time, so nothing is held for you yet. We'll email you if one becomes available. For a guaranteed pickup, please book another time or car type.",
} as const;

export const CONFIRMED = {
  subject: 'Booking confirmed',
  title: 'Your booking is confirmed',
  closing: [
    ['The driver details will be sent to you 1 day before your pickup schedule.', 'We will send your invoice separately via email.'],
    [
      'Please also ensure that you regularly check your email so you do not miss any important updates regarding your service.',
      'In addition, kindly confirm that your phone number will be active and reachable on the day of the pickup service. It would be greatly appreciated if the number is connected to WhatsApp, as this will make communication with the driver much easier if needed.',
    ],
    ['If there are any changes to your pickup schedule, please let us know in advance.'],
    ['Please kindly check and confirm if all data are correct.', 'Thank you, and we look forward to serving you.'],
  ],
  signOff: ['Best regards,', ORG.name],
} as const;

export const CONTACT = {
  question: 'Questions? Reply to this email or chat with us on WhatsApp, 24/7.',
  whatsappButton: 'Chat on WhatsApp',
} as const;
