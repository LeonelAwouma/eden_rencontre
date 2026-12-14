import { describe, test, expect } from "vitest";
import {
  registrationGaps, needsCompletion, completionSteps, nextAfterCompletion, mergePrefillWithDraft,
  type CompletionProfile,
} from "./registration-completion";

const COMPLETE: CompletionProfile = {
  status: "pending", name: "Awa Mballa", first_name: "Awa", last_name: "Mballa", pseudo: "Awa",
  gender: "femme", birth_date: "1995-11-03", civil_status: "Célibataire", country: "Cameroun", city: "Douala",
  phone: "+237690123456", profile_photos: ["f/photo-1.jpg"], selfie_url: "f/selfie-1.jpg",
};

describe("registrationGaps", () => {
  test("profil complet avec charte : aucun manque", () => {
    expect(registrationGaps(COMPLETE, { hasCharter: true })).toEqual({ identity: [], essentials: [], verification: [] });
  });

  test("fiche absente : tout manque", () => {
    const gaps = registrationGaps(null, { hasCharter: false });
    expect(gaps.identity).toEqual(["name", "pseudo"]);
    expect(gaps.essentials).toEqual(["gender", "birthDate", "civilStatus", "country", "city", "phone"]);
    expect(gaps.verification).toEqual(["photo", "selfie", "charter"]);
  });

  test("le nom complet suffit, prénom/nom séparés facultatifs ; valeurs blanches = vides", () => {
    const gaps = registrationGaps({ ...COMPLETE, first_name: null, last_name: null, pseudo: "  ", city: " " }, { hasCharter: true });
    expect(gaps.identity).toEqual(["pseudo"]);
    expect(gaps.essentials).toEqual(["city"]);
  });

  test("date illisible et photos vides détectées", () => {
    const gaps = registrationGaps({ ...COMPLETE, birth_date: "03/11/1995", profile_photos: [null, ""] }, { hasCharter: true });
    expect(gaps.essentials).toEqual(["birthDate"]);
    expect(gaps.verification).toEqual(["photo"]);
  });
});

describe("needsCompletion", () => {
  test("fiche absente (compte Auth seul) : oui", () => {
    expect(needsCompletion(null, registrationGaps(null, { hasCharter: false }))).toBe(true);
  });

  test("en attente et complet : non (page d'attente)", () => {
    expect(needsCompletion(COMPLETE, registrationGaps(COMPLETE, { hasCharter: true }))).toBe(false);
  });

  test("en attente sans selfie ou sans charte : oui", () => {
    const noSelfie = { ...COMPLETE, selfie_url: null };
    expect(needsCompletion(noSelfie, registrationGaps(noSelfie, { hasCharter: true }))).toBe(true);
    expect(needsCompletion(COMPLETE, registrationGaps(COMPLETE, { hasCharter: false }))).toBe(true);
  });

  test("photos différées (seule la photo manque) : non, pas de boucle avec la page d'attente", () => {
    const deferred = { ...COMPLETE, profile_photos: [] };
    expect(needsCompletion(deferred, registrationGaps(deferred, { hasCharter: true }))).toBe(false);
  });

  test("approuvé sans selfie ni charte : non (déjà validé par l'admin)", () => {
    const approved = { ...COMPLETE, status: "approved", selfie_url: null };
    expect(needsCompletion(approved, registrationGaps(approved, { hasCharter: false }))).toBe(false);
  });

  test("rejeté ou suspendu : jamais, même incomplet", () => {
    for (const status of ["rejected", "suspended"]) {
      const p = { status };
      expect(needsCompletion(p, registrationGaps(p, { hasCharter: false }))).toBe(false);
    }
  });
});

describe("completionSteps", () => {
  test("fiche absente : toutes les étapes puis le récapitulatif", () => {
    expect(completionSteps(null, registrationGaps(null, { hasCharter: false })))
      .toEqual(["identity", "essentials", "verification", "review"]);
  });

  test("seul le téléphone manque : informations puis récapitulatif", () => {
    const p = { ...COMPLETE, phone: null };
    expect(completionSteps(p, registrationGaps(p, { hasCharter: true }))).toEqual(["essentials", "review"]);
  });

  test("approuvé : jamais l'étape de vérification", () => {
    const p = { ...COMPLETE, status: "approved", city: null, selfie_url: null };
    expect(completionSteps(p, registrationGaps(p, { hasCharter: false }))).toEqual(["essentials", "review"]);
  });

  test("compte créé par l'admin (en attente, sans selfie ni charte) : vérification demandée", () => {
    const p = { ...COMPLETE, selfie_url: null, civil_status: null };
    expect(completionSteps(p, registrationGaps(p, { hasCharter: false }))).toEqual(["essentials", "verification", "review"]);
  });
});

test("nextAfterCompletion : approuvé → questionnaire, sinon attente de validation", () => {
  expect(nextAfterCompletion("approved")).toBe("/onboarding");
  expect(nextAfterCompletion("pending")).toBe("/register/pending");
  expect(nextAfterCompletion(null)).toBe("/register/pending");
});

describe("mergePrefillWithDraft (reprise après actualisation)", () => {
  test("le brouillon l'emporte, sauf ses valeurs vides", () => {
    const prefill = { pseudo: "Awa", city: "Douala", phoneLocal: "", gender: "femme" };
    const draft = { pseudo: "Awa2", city: "", phoneLocal: "690123456" };
    expect(mergePrefillWithDraft(prefill, draft)).toEqual({ pseudo: "Awa2", city: "Douala", phoneLocal: "690123456", gender: "femme" });
  });

  test("sans brouillon : préremplissage tel quel", () => {
    expect(mergePrefillWithDraft({ a: "x" }, null)).toEqual({ a: "x" });
  });
});
