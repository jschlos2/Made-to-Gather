function toUtc(value, zone) {
  if (!/^\d{8}T\d{6}$/.test(value ?? '')) return null;
  const iso = value.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6');
  const wallTime = Date.parse(iso + 'Z');
  if (!Number.isFinite(wallTime)) return null;
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const local = (ms) => formatter.format(ms).replace(' ', 'T');
  let utc = wallTime;
  for (let step = 0; step < 3; step++) {
    if (local(utc) === iso) return new Date(utc);
    utc += wallTime - Date.parse(local(utc) + 'Z');
  }
  return null;
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const escape = (value) => value.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[;,]/g, '\\$&');

function fold(line) {
  const encoder = new TextEncoder();
  let result = '', bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) { result += '\r\n '; bytes = 1; }
    result += char;
    bytes += size;
  }
  return result;
}

export function attendingCalendar(event, venue, address) {
  const { start, end, timeZone } = event.calendar;
  const from = toUtc(start, timeZone), until = toUtc(end, timeZone);
  if (!from || !until || until <= from) return undefined;
  const title = event.title;
  const location = [venue, address].join(', ');
  const google = new URL('https://calendar.google.com/calendar/render');
  google.search = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(from)}/${stamp(until)}`, ctz: timeZone, location }).toString();
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Made to Gather//Event RSVP//EN', 'BEGIN:VEVENT',
    `UID:${event.internalId}@made-to-gather.pages.dev`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(from)}`, `DTEND:${stamp(until)}`, `SUMMARY:${escape(title)}`,
    `LOCATION:${escape(location)}`, 'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
  return { google: google.href, ics };
}
