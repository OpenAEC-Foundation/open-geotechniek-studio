// Bedrijfsprofiel van een sondeerbedrijf: de paar gegevens waaruit de huisstijl van het rapport volgt.
// Opslaan zet de eigen huisstijl (naam, logo, kleur, contactregel) en kiest die als bron voor de rapporten.
import { getSetting, setSetting } from "../store";
import { getOwnBrand, saveOwnBrand, setBrandMode } from "../report/brandSettings";
import { EMPTY_PROFILE, brandFromProfile, type CompanyProfile } from "./profileBrand";

export { EMPTY_PROFILE, CPT_REPORT_SECTIONS, brandFromProfile, contactLine, profileProblems, type CompanyProfile } from "./profileBrand";

const KEY = "sondeerbedrijf.profile";

export async function loadProfile(): Promise<CompanyProfile> {
  const saved = await getSetting<Partial<CompanyProfile> | null>(KEY, null);
  if (saved) return { ...EMPTY_PROFILE, ...saved };
  // Eerste keer: neem over wat er al als eigen huisstijl is ingesteld.
  const own = await getOwnBrand();
  return { ...EMPTY_PROFILE, name: own.organization ?? "", website: own.website ?? "", accent: own.accent ?? EMPTY_PROFILE.accent, logoDataUrl: own.logoDataUrl };
}

export async function saveProfile(p: CompanyProfile): Promise<void> {
  await setSetting(KEY, p);
  await saveOwnBrand(brandFromProfile(p, await getOwnBrand()));
  await setBrandMode("eigen");
}
