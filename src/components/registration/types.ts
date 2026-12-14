import type { LocationChoice } from "@/components/geo/cameroon-city-picker";

/**
 * Partagé entre le parcours classique (register/page.tsx), Google, et la complétion d'un
 * compte déjà existant (« complete » : onboarding/complete-registration/page.tsx pour un
 * compte e-mail/mot de passe ou Google, qui ne remplit que ce qui manque).
 */
export type RegistrationMode = "classic" | "google" | "complete";

/** Blocs de l'étape « Mon profil essentiel » ; la complétion n'affiche que ceux qui manquent. */
export type ProfileStepField = "gender" | "birthDate" | "civilStatus" | "location" | "phone";
export const ALL_PROFILE_STEP_FIELDS: ProfileStepField[] = ["gender", "birthDate", "civilStatus", "location", "phone"];

/**
 * Données collectées pendant les 3 étapes. birthDate reste en ISO (AAAA-MM-JJ)
 * de bout en bout — seul BirthDateInput l'affiche au format JJ/MM/AAAA.
 * discoverySource et marriageVision ont été retirés : ils se renseignent
 * désormais depuis /dashboard/profile, après l'inscription.
 */
export interface RegistrationFormData {
  pseudo: string;
  /** « phone » : inscription sans e-mail, par numéro seulement (validation manuelle de l'admin, aucun OTP). */
  signupMethod: "email" | "phone";
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  gender: string;
  birthDate: string;
  civilStatus: string;
  region: string;
  country: string;
  city: string;
  /** Localisation structurée (Cameroun) + niveau d'affichage choisi ; null = aucun choix. */
  location: LocationChoice | null;
  phoneIso: string;
  phoneLocal: string;
  charterAuthorizeVerification: boolean;
  charterCommitRespectful: boolean;
  charterAcceptFull: boolean;
}

export const INITIAL_REGISTRATION_FORM_DATA: RegistrationFormData = {
  pseudo: "",
  signupMethod: "email",
  email: "",
  password: "",
  firstName: "",
  lastName: "",
  gender: "",
  birthDate: "",
  civilStatus: "",
  region: "",
  country: "",
  city: "",
  location: null,
  phoneIso: "CM",
  phoneLocal: "",
  charterAuthorizeVerification: false,
  charterCommitRespectful: false,
  charterAcceptFull: false,
};
