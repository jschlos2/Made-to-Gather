export function readPrivateVenue(event, env) {
  const binding = event.hostOnly?.privateVenueSecret;
  const raw = binding && env[binding];
  if (typeof raw !== 'string') return undefined;
  try {
    const { venue, address } = JSON.parse(raw);
    if (typeof venue !== 'string' || typeof address !== 'string') return undefined;
    if (!venue.trim() || !address.trim() || venue.length > 200 || address.length > 400) return undefined;
    return { venue: venue.trim(), address: address.trim() };
  } catch {
    return undefined;
  }
}
