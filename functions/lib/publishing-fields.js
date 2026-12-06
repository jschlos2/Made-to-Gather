export class PublishingError extends Error {
  constructor(status, message, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const timeZones = [
  ['America/Los_Angeles', 'Pacific time'], ['America/Denver', 'Mountain time'],
  ['America/Phoenix', 'Arizona time'], ['America/Chicago', 'Central time'],
  ['America/New_York', 'Eastern time'], ['America/Anchorage', 'Alaska time'],
  ['Pacific/Honolulu', 'Hawaii time'], ['Europe/London', 'London'],
  ['Europe/Paris', 'Central European time'], ['Asia/Kolkata', 'India time'],
  ['Asia/Tokyo', 'Japan time'], ['Australia/Sydney', 'Sydney'], ['UTC', 'UTC'],
];

const defaultRsvp = { maxAdults: 1, maxChildren: 0, contact: 'none', dietary: false, message: false };

export function editorFields(raw) {
  const fields = JSON.parse(raw || '{}');
  return {
    hostName: '', date: '', time: '', timeZone: 'America/Los_Angeles', location: '',
    ...fields, rsvp: { ...defaultRsvp, ...fields.rsvp },
  };
}

export function fieldError(fields) {
  return new PublishingError(422, 'Review the highlighted fields and try again.', fields);
}

export function validateDetails(input) {
  const errors = {};
  const limits = { title: 100, hostName: 100, location: 250, details: 1000 };
  const values = {};
  for (const [key, limit] of Object.entries(limits)) {
    values[key] = String(input[key] ?? '').trim();
    if (values[key].length > limit) errors[key] = `Use ${limit} characters or fewer.`;
  }
  const { date = '', time = '', timeZone = '' } = input;
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)) errors.date = 'Enter a valid calendar date.';
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = 'Enter a valid start time.';
  if (!timeZones.some(([zone]) => zone === timeZone)) errors.timeZone = 'Choose a time zone.';
  if (Object.keys(errors).length) throw fieldError(errors);
  return { ...values, date, time, timeZone };
}

export function validateSettings(input) {
  const errors = {};
  const maxAdults = Number(input.maxAdults);
  const maxChildren = Number(input.maxChildren);
  if (!input.maxAdults || !Number.isInteger(maxAdults) || maxAdults < 1 || maxAdults > 12) errors.maxAdults = 'Choose 1 to 12 adults.';
  if (!input.maxChildren || !Number.isInteger(maxChildren) || maxChildren < 0 || maxChildren > 12) errors.maxChildren = 'Choose 0 to 12 children.';
  if (!['none', 'optional', 'required'].includes(input.contact)) errors.contact = 'Choose how to collect email addresses.';
  if (Object.keys(errors).length) throw fieldError(errors);
  return { maxAdults, maxChildren, contact: input.contact, dietary: input.dietary === 'on', message: input.message === 'on' };
}

export function missingPublicationFields(event) {
  const fields = editorFields(event.draft_editor);
  return {
    ...(!event.draft_title && { title: 'Add an event title.' }),
    ...(!fields.hostName && { hostName: 'Add a host name.' }),
    ...(!fields.date && { date: 'Choose a date.' }),
    ...(!fields.time && { time: 'Choose a start time.' }),
    ...(!fields.location && { location: 'Add a location or a guest-visible area.' }),
  };
}

export function validateGuest(input, { rsvp }) {
  const attending = input.attendance === 'yes';
  const enabled = (key, limit) => String(input[key] ?? '').trim().slice(0, limit + 1);
  const name = enabled('name', 100);
  const email = rsvp.contact === 'none' ? '' : enabled('email', 254);
  const dietary = attending && rsvp.dietary ? enabled('dietary', 500) : '';
  const message = rsvp.message ? enabled('message', 500) : '';
  const adults = attending ? Number(input.adults ?? 1) : 0;
  const children = attending ? Number(input.children ?? 0) : 0;
  const errors = {};
  if (!name || name.length > 100) errors.name = 'Enter a name of up to 100 characters.';
  if (!Number.isInteger(adults) || adults < 0 || adults > rsvp.maxAdults ||
      !Number.isInteger(children) || children < 0 || children > rsvp.maxChildren ||
      (attending && adults + children < 1)) errors.adults = 'Choose a valid party size.';
  if ((rsvp.contact === 'required' || email) && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) errors.email = 'Enter a valid email address.';
  if (dietary.length > 500) errors.dietary = 'Use 500 characters or fewer.';
  if (message.length > 500) errors.message = 'Use 500 characters or fewer.';
  if (Object.keys(errors).length) throw fieldError(errors);
  return { name, email, adults, children, dietary, message };
}
