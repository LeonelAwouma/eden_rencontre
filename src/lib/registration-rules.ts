/**
 * Règles communes de l'inscription, partagées par le navigateur et le serveur
 * (aucune dépendance) : une seule définition, au lieu d'une par page.
 */

export const MIN_REGISTRATION_AGE = 18;

/**
 * Profil de base complet = genre, pays et ville renseignés dans profiles.
 * Utilisé par la garde de l'espace membre, la page « Complétez votre profil »
 * (Google) et l'admin. Le pseudo a sa propre fenêtre (member-gate) : il ne doit
 * pas renvoyer un membre vers tout le formulaire d'inscription, selfie compris.
 */
export function isRegistrationComplete(p: { gender?: unknown; country?: unknown; city?: unknown } | null | undefined): boolean {
  return !!(p && p.gender && p.country && p.city);
}

/**
 * Informations de profil réclamées à l'entrée de l'espace membre (MemberGate),
 * dans une seule fenêtre, quand elles manquent : comptes créés par l'admin
 * depuis une fiche incomplète, inscriptions anciennes. Le pseudonyme et le
 * téléphone sont gérés à part (getMyAccountStatus) ; genre, pays et ville
 * renvoient vers tout le formulaire (isRegistrationComplete).
 */
export type MissingProfileDetail = "birthDate" | "civilStatus" | "marriageVision" | "photo";

export function missingProfileDetails(
  p: { birth_date?: unknown; civil_status?: unknown; marriage_vision?: unknown } | null | undefined,
  hasProfilePhoto: boolean,
): MissingProfileDetail[] {
  const missing: MissingProfileDetail[] = [];
  if (!isRealBirthDateIso(typeof p?.birth_date === "string" ? p.birth_date.slice(0, 10) : null)) missing.push("birthDate");
  if (!(typeof p?.civil_status === "string" && p.civil_status.trim())) missing.push("civilStatus");
  if (!(Array.isArray(p?.marriage_vision) && p.marriage_vision.some((v) => typeof v === "string" && v.trim()))) missing.push("marriageVision");
  if (!hasProfilePhoto) missing.push("photo");
  return missing;
}

/**
 * Vrai si `iso` est une date calendaire réelle au format AAAA-MM-JJ (rejette les
 * dates impossibles comme 2023-02-30 ; gère nativement les années bissextiles via
 * le round-trip Date → ISO). Ne dit rien sur l'âge — voir `isAdultBirthDate`.
 */
export function isRealBirthDateIso(iso: unknown): iso is string {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const birth = new Date(`${iso}T00:00:00Z`);
  return !isNaN(birth.getTime()) && birth.toISOString().slice(0, 10) === iso;
}

/** Date de naissance au format du formulaire (AAAA-MM-JJ), réelle, et majeure. */
export function isAdultBirthDate(iso: unknown, minAge = MIN_REGISTRATION_AGE): boolean {
  if (!isRealBirthDateIso(iso)) return false;
  const birth = new Date(`${iso}T00:00:00Z`);
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const m = now.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birth.getUTCDate())) age--;
  return age >= minAge && age < 120;
}
