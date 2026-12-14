import { translate } from "./public/i18n.js";
import type { Language } from "./story";

type Limit = { label: string; value: string; resetsAt?: string };
type LimitGroup = { name: string; limits: Limit[] };
type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const label = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 160) : "";
const decimal = (value: unknown): value is string => typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
const percentFormat = (language: Language) => new Intl.NumberFormat(language, { maximumFractionDigits: 12 });

function resetDate(timestamp: number) {
  // Some CLIs return the Unix epoch before a reset has been scheduled.
  if (Number.isFinite(timestamp) && timestamp > 0 && timestamp <= 8.64e15) {
    return new Date(timestamp).toISOString();
  }
}

function durationLabel(minutes: unknown, fallback: string, language: Language) {
  if (typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes <= 0) return fallback;
  const [unit, amount] = minutes % 1440 === 0 ? ["day", minutes / 1440] :
    minutes % 60 === 0 ? ["hour", minutes / 60] : ["minute", minutes];
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "long" }).format(amount);
}

export function codexLimits(result: unknown, language: Language = "id"): LimitGroup[] {
  const percent = percentFormat(language);
  const { rateLimits, rateLimitsByLimitId } = fields(result);
  const buckets = Object.entries(fields(rateLimitsByLimitId));
  if (!buckets.length) buckets.push(["codex", rateLimits]);
  return buckets.flatMap(([id, bucket]) => {
    const { limitName, primary, secondary, individualLimit } = fields(bucket);
    const limits = [primary, secondary].flatMap((entry, index) => {
      const { usedPercent, windowDurationMins, resetsAt } = fields(entry);
      if (typeof usedPercent !== "number" || !Number.isFinite(usedPercent) || usedPercent < 0) return [];
      return [{
        label: durationLabel(windowDurationMins, translate(language, index === 0 ? "Jendela utama" : "Jendela tambahan"), language),
        value: translate(language, "{0}% terpakai", percent.format(usedPercent)),
        resetsAt: typeof resetsAt === "number" ? resetDate(resetsAt * 1000) : undefined
      }];
    });
    const { used, limit, unit, resetsAt } = fields(individualLimit);
    if (decimal(used) && (decimal(limit) || limit === "unlimited") &&
        (unit === "usd" || unit === "credit" || unit === undefined)) {
      const amount = (value: string) => unit === "usd" ? `US$ ${value}` : translate(language, "{0} kredit", value);
      limits.push({
        label: translate(language, "Pengeluaran bulanan"),
        value: limit === "unlimited" ? translate(language, "{0} terpakai (tanpa plafon)", amount(used)) :
          translate(language, "{0} dari {1}", amount(used), amount(limit)),
        resetsAt: typeof resetsAt === "number" ? resetDate(resetsAt * 1000) : undefined
      });
    }
    return limits.length ? [{ name: label(limitName) || (id === "codex" ? "Codex" : id), limits }] : [];
  });
}

export function antigravityLimits(reply: unknown, language: Language = "id"): LimitGroup[] {
  const percent = percentFormat(language);
  const { status, command, response } = fields(reply);
  const { name, data } = fields(command);
  if (status !== "SUCCESS" || name !== "usage") return [];
  const { groups } = fields(data);
  if (!Array.isArray(groups)) return [];
  // The command also emits a tab-separated display value for count-based quotas.
  const rows = typeof response === "string" ? response.split(/\r?\n/).map(line => line.split("\t")) : [];
  return groups.flatMap(group => {
    const { name, buckets } = fields(group);
    if (!label(name) || !Array.isArray(buckets)) return [];
    const limits = buckets.flatMap(bucket => {
      const { name: bucketName, window, remaining_fraction: fraction, reset_time: reset } = fields(bucket);
      if (!label(bucketName)) return [];
      const reported = rows.find(([groupName, rowName]) => groupName === name && rowName === bucketName)?.[2];
      const value = typeof fraction === "number" && fraction >= 0 && fraction <= 1
        ? translate(language, "{0} tersisa", percent.format(fraction * 100) + "%")
        : reported && /^\d+(?:\.\d+)?%?$/.test(reported) ? translate(language, "{0} tersisa", reported) : "";
      if (!value) return [];
      return [{
        label: window === "weekly" ? translate(language, "Mingguan") :
          /^five.hour limit remaining$/i.test(label(bucketName)) ? durationLabel(300, "", language) : label(bucketName),
        value,
        resetsAt: typeof reset === "string" && /^\d{4}-\d\d-\d\dT/.test(reset) ? resetDate(Date.parse(reset)) : undefined
      }];
    });
    return limits.length ? [{ name: label(name), limits }] : [];
  });
}

// CodexBar maps Cursor's split plan to secondary and tertiary. Primary is
// overall usage, or a weekly window for accounts on a unified plan.
export function cursorLimits(payload: unknown, language: Language = "id"): LimitGroup[] {
  const rows = Array.isArray(payload) ? payload : [payload];
  const row = rows.find(item => fields(item).provider === "cursor");
  const usage = fields(fields(row).usage);
  const percent = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  function bucket(key: string, name: string): LimitGroup[] {
    const { usedPercent, resetsAt } = fields(usage[key]);
    if (typeof usedPercent !== "number" || !Number.isFinite(usedPercent) || usedPercent < 0) return [];
    return [{ name, limits: [{
      label: translate(language, "Pemakaian"),
      value: translate(language, "{0}% terpakai", percent.format(usedPercent)),
      resetsAt: typeof resetsAt === "string" ? resetDate(Date.parse(resetsAt)) : undefined
    }] }];
  }
  const split = [...bucket("secondary", "Cursor · Auto / Composer"), ...bucket("tertiary", translate(language, "API · Pihak ketiga"))];
  return split.length ? split : bucket("primary", translate(language, "Kuota gabungan"));
}
