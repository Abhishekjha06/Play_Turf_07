export function passportRate(numerator, denominator, factor = 1) {
  return denominator ? (numerator * factor / denominator).toFixed(2) : '—';
}

export const passportImagePath = '/player-passport/preview.png';
export const passportUrl = (id, origin) => new URL('/player-passport/' + id + '/', origin);
