import { Cron } from "croner";

export const kinds = ["once", "daily", "weekly", "interval", "cron"] as const;
export type Kind = (typeof kinds)[number];
export type ScheduleExpr = {
  timezone: string;
  date?: string;
  time?: string;
  day?: number;
  minutes?: number;
  cron?: string;
};

// Both the editor and the DO use the same clock. Cron is only a calendar
// calculator here. Durable Object alarms own all wakeups.
export function nextRun(
  kind: Kind,
  expr: ScheduleExpr,
  after: number,
  anchor = after,
) {
  if (
    !expr ||
    typeof expr.timezone !== "string" ||
    !expr.timezone ||
    !kinds.includes(kind)
  )
    throw new Error("Invalid schedule");
  const timezone = expr.timezone;
  new Intl.DateTimeFormat("en", { timeZone: timezone });
  if (kind === "interval") {
    const minutes = expr.minutes!;
    if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525600)
      throw new Error("Invalid interval");
    const step = minutes * 60000;
    return anchor + (Math.floor((after - anchor) / step) + 1) * step;
  }
  let pattern: string;
  if (kind === "cron") {
    if (
      typeof expr.cron !== "string" ||
      expr.cron.length > 160 ||
      expr.cron.trim().split(/\s+/).length !== 5
    )
      throw new Error("Expected five cron fields");
    pattern = expr.cron.trim();
  } else {
    if (
      typeof expr.time !== "string" ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(expr.time)
    )
      throw new Error("Invalid time");
    const [hour, minute] = expr.time.split(":");
    if (kind === "once") {
      if (
        typeof expr.date !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(expr.date) ||
        new Date(expr.date).toISOString().slice(0, 10) !== expr.date
      )
        throw new Error("Invalid date");
      pattern = expr.date + "T" + expr.time + ":00";
    } else {
      if (
        kind === "weekly" &&
        (!Number.isInteger(expr.day) || expr.day! < 0 || expr.day! > 6)
      )
        throw new Error("Invalid weekday");
      pattern = [
        minute,
        hour,
        "*",
        "*",
        kind === "weekly" ? expr.day : "*",
      ].join(" ");
    }
  }
  const next = new Cron(pattern, { timezone, paused: true }).nextRun(
    new Date(after),
  );
  return next && next.getTime() > after ? next.getTime() : null;
}
