import { numberLocale } from "../../i18n";

/** Getal in de notatie van de actieve taal. */
export const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toLocaleString(numberLocale(), { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
