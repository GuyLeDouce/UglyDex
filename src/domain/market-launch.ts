// Midnight at the January reset in America/Toronto. Matched in UglyBot.
const reset = Date.parse('2027-01-01T00:00:00-05:00');
export const marketOpen = (now = Date.now()) => now >= reset;
