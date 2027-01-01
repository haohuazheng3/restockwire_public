// Use the same punctuation, time zone label and spacing in Node, Safari and
// Chromium. CLDR's default en-US format may insert “at” or narrow spaces.
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  hourCycle: "h12",
  minute: "2-digit",
  second: "2-digit",
});
export function stockClock(at: number, short = false) {
  const { month, day, year, hour, minute, second, dayPeriod } = Object.fromEntries(
    eastern.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  const time = `${hour}:${minute}:${second} ${dayPeriod} ET`;
  return short ? time : `${month} ${day}, ${year}, ${time}`;
}
