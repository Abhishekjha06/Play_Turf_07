const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'long' });

export function defaultRoomName(now = new Date()) {
  const hour = now.getHours();
  let period = 'Night';
  if (hour >= 5 && hour < 12) period = 'Morning';
  else if (hour >= 12 && hour < 17) period = 'Afternoon';
  else if (hour >= 17 && hour < 21) period = 'Evening';

  return `${weekday.format(now)} ${period} Clash`;
}
