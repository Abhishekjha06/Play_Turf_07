import { expect, it } from 'vitest';
import { defaultRoomName } from '@/scoreroom/room-name';

it.each([
  [0, 0, 'Night'],
  [4, 59, 'Night'],
  [5, 0, 'Morning'],
  [11, 59, 'Morning'],
  [12, 0, 'Afternoon'],
  [16, 59, 'Afternoon'],
  [17, 0, 'Evening'],
  [20, 59, 'Evening'],
  [21, 0, 'Night'],
])('names a room created on Sunday at %i:%i', (hour, minute, period) => {
  expect(defaultRoomName(new Date(2027, 0, 3, hour, minute))).toBe(`Sunday ${period} Clash`);
});

it('uses the weekday of the local creation time', () => {
  expect(defaultRoomName(new Date(2027, 0, 4, 0))).toBe('Monday Night Clash');
});
