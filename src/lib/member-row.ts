// Colonnes et conversion d'une ligne « profiles » en MemberProfile, telles que les lit la liste
// « Découvrir ». Module sans dépendance (ni client Supabase, ni React) pour être partagé par
// src/lib/social.ts et par les scripts Node (scripts/diagnose-discover.ts) : le diagnostic
// calcule ainsi exactement le même pourcentage que l'application.
import type { MemberProfile } from "./chat";

export const PROFILE_COLS =
  "id, name, pseudo, email, city, country, region, gender, birth_date, civil_status, profession, bio, marriage_vision, avatar_url, verification_status";

// Champs du questionnaire d'un AUTRE membre lus par l'algorithme de matching
// (src/lib/matching/adapter.ts) — et uniquement ceux-là : jamais la section privée
// « Santé », ni les réponses libres que le calcul n'utilise pas, ni les dettes
// (réponse sensible, traitée comme neutre pour tout le monde).
//
// Cette liste DOIT couvrir chaque champ lu par l'adaptateur. Auparavant il en
// manquait la plupart (estChretien, denomination, priere, nbEnfants…) : chaque
// autre membre était vu comme « non chrétien pratiquant » et éliminé, ce qui
// rendait le matching beaucoup trop strict.
const MATCH_TEXT_FIELDS = [
  "estChretien", "denomination", "bapteme", "priere", "implication", "membreActif", "role",
  "relationDieu", "roleDieu", "limitesRelationnelles", "rythmeRelation", "nbEnfants",
  "educationEnfants", "femmeTravail", "dime", "rythme", "organisation", "hobbies",
] as const;
const MATCH_JSON_FIELDS = ["trancheAge", "langues", "attentes", "limitesSpirituelles", "limitesComportementales"] as const;
const MATCH_QUESTIONNAIRE_COLS = [
  ...MATCH_TEXT_FIELDS.map((f) => `${f}:questionnaire->>${f}`),
  ...MATCH_JSON_FIELDS.map((f) => `${f}:questionnaire->${f}`),
].join(", ");

export const FULL_PROFILE_COLS = `${PROFILE_COLS}, ${MATCH_QUESTIONNAIRE_COLS}`;

/**
 * Le questionnaire d'un AUTRE membre tel que le voit le matching (mêmes champs
 * que MATCH_QUESTIONNAIRE_COLS). Sert à l'admin pour afficher exactement le
 * pourcentage que voient les membres.
 */
export function pickMatchFields(q: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const src = q || {};
  return Object.fromEntries(
    [...MATCH_TEXT_FIELDS, ...MATCH_JSON_FIELDS]
      .map((f) => [f, src[f]] as const)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
  );
}

export function mapRow(d: any): MemberProfile {
  return {
    id: d.id,
    name: d.pseudo || d.name,
    email: d.email,
    city: d.city,
    country: d.country,
    region: d.region,
    gender: d.gender,
    birthDate: d.birth_date,
    civilStatus: d.civil_status,
    profession: d.profession,
    bio: d.bio,
    marriageVision: d.marriage_vision,
    avatar_url: d.avatar_url,
    verification_status: d.verification_status,
    // Seules les réponses présentes : un questionnaire vide reste vide (le matching
    // le reconnaît alors comme « pas encore rempli » au lieu d'inventer des réponses).
    questionnaire: Object.fromEntries(
      [...MATCH_TEXT_FIELDS, ...MATCH_JSON_FIELDS]
        .map((f) => [f, d[f]] as const)
        .filter(([, v]) => v !== null && v !== undefined && v !== "")
    ),
  };
}
