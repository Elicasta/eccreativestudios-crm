const DATE_FORMAT = {
  month: "short",
  day: "numeric",
  year: "numeric",
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function shiftDate(offsetDays, base = new Date()) {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  date.setDate(date.getDate() + Number(offsetDays || 0));
  return date;
}

export function studioDate(offsetDays = 0, base = new Date()) {
  return shiftDate(offsetDays, base).toLocaleDateString("en-US", DATE_FORMAT);
}

export function calendarWindow(length = 30, base = new Date()) {
  const start = shiftDate(0, base);
  return Array.from({ length }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      key: date.toLocaleDateString("en-US", DATE_FORMAT),
      day: date.getDate(),
      weekday: WEEKDAYS[date.getDay()],
      weekdayIndex: date.getDay(),
      month: date.toLocaleDateString("en-US", { month: "long" }),
      year: date.getFullYear(),
      isToday: index === 0,
    };
  });
}

export function calendarRangeLabel(days = []) {
  if (!days.length) return "";
  const first = days[0];
  const last = days[days.length - 1];
  if (first.month === last.month && first.year === last.year) {
    return `${first.month} ${first.year}`;
  }
  if (first.year === last.year) {
    return `${first.month} – ${last.month} ${first.year}`;
  }
  return `${first.month} ${first.year} – ${last.month} ${last.year}`;
}
