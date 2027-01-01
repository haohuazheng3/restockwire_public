/**
 * The one sentence every section page carries about the two speeds (owner's request, 1 January 2027).
 * The member figure comes from each section's own `fastSeconds`; the standard figures are the
 * site's public ones and are the same in every section.
 */
export const standardMinutes = 1;
export const delayMinutes = 5;

export const tierLine = (fastSeconds: number) =>
  `Members: checks as fast as every ${fastSeconds} seconds, no delay. ` +
  `Standard: about every ${standardMinutes === 1 ? "minute" : standardMinutes + " minutes"}, and may run ${delayMinutes}+ minutes behind.`;
