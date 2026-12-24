import { useStore } from "zustand";
import { reportBrand } from "./reportBrand";

/** De huisstijl in een component. */
export const useReportBrand = <T,>(select: (state: ReturnType<typeof reportBrand.getState>) => T): T => useStore(reportBrand, select);
