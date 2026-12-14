export const minuteFloor = (now: number) => Math.floor(now / 60_000) * 60_000;

export function visitTime(date: string, time: string) {
  return new Date(`${date}T${time}`);
}

export function isPastVisitTime(date: string, time: string, now = Date.now()) {
  return +visitTime(date, time) < minuteFloor(now);
}
