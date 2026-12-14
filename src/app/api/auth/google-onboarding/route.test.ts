import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeDb, newWorld, type FakeWorld, type Row } from "@/test-utils/fake-db";

/**
 * Finalisation d'inscription d'un compte DÉJÀ authentifié (Google ou e-mail/mot de passe) :
 * identité lue dans le jeton seulement, aucune création de compte Auth, statut conservé,
 * rien d'écrasé par du vide, comptes rejetés/suspendus/coachs refusés.
 */

const h = vi.hoisted(() => ({ world: null as unknown as FakeWorld, emails: [] as string[] }));

vi.mock("@/lib/supabase-admin", () => ({ getSupabaseAdmin: () => createFakeDb(h.world) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => { void fn(); } }));
vi.mock("@/lib/email", () => ({ sendRegistrationReceivedEmail: async (to: string) => { h.emails.push(to); } }));
vi.mock("@/lib/registration-incident", () => ({ reportRegistrationFailure: async () => {} }));
vi.mock("@/lib/referrals", () => ({ captureReferral: async () => {}, REFERRAL_COOKIE: "eden_ref" }));
vi.mock("@/lib/geo/member-location-server", () => ({ saveMemberLocation: async () => ({ ok: true }) }));
vi.mock("@/lib/registration-media", async (orig) => ({
  ...(await orig<typeof import("@/lib/registration-media")>()),
  resolveRegistrationAvatar: async () => null,
  discardLivenessFrames: async () => {},
}));

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FOLDER = "33333333-3333-4333-8333-333333333333";
const SELFIE = `${FOLDER}/selfie-44444444-4444-4444-8444-444444444444.jpg`;
const PHOTO = `${FOLDER}/photo-55555555-5555-4555-8555-555555555555.jpg`;

const BODY = {
  pseudo: "Awa", firstName: "Awa", lastName: "Mballa", gender: "femme", birthDate: "1995-11-03",
  civilStatus: "Célibataire", region: "Afrique", country: "Cameroun", city: "Douala", phone: "+237690123456",
  charterAuthorizeVerification: true, charterCommitRespectful: true, charterAcceptFull: true,
  selfiePath: SELFIE, profilePhotoPaths: [PHOTO],
};

const post = (body: Record<string, unknown>) => new NextRequest("http://x/api/auth/google-onboarding", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer jeton" },
  body: JSON.stringify(body),
});

const profiles = () => (h.world.tables.profiles ?? []) as Row[];
const mine = () => profiles().find((p) => p.id === ME);

beforeEach(() => {
  h.world = newWorld();
  h.world.user = { id: ME, email: "awa@exemple.com" };
  h.world.validTokens = ["jeton"];
  h.world.authUsers = { [ME]: { id: ME, email: "awa@exemple.com", user_metadata: {} } };
  h.world.tables = { profiles: [], coach_accounts: [], charter_acceptances: [] };
  h.emails = [];
});

describe("POST /api/auth/google-onboarding : compte Auth sans fiche profiles", () => {
  test("crée la fiche avec l'id du jeton, en attente, sans créer de compte Auth", async () => {
    const { POST } = await import("./route");
    const res = await POST(post(BODY));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, status: "pending", next: "/register/pending" });
    expect(profiles()).toHaveLength(1);
    expect(mine()).toMatchObject({ status: "pending", pseudo: "Awa", first_name: "Awa", last_name: "Mballa", name: "Awa Mballa", phone: "+237690123456", selfie_url: SELFIE, profile_photos: [PHOTO], email: "awa@exemple.com" });
    expect(h.world.authAdminCalls).not.toContain("createUser");
    expect(h.world.tables.charter_acceptances).toHaveLength(1);
    expect(h.emails).toEqual(["awa@exemple.com"]);
  });

  test("idempotente : un second envoi met à jour la même fiche, sans doublon ni second e-mail", async () => {
    const { POST } = await import("./route");
    await POST(post(BODY));
    const again = await POST(post({ ...BODY, pseudo: "Awa95" }));
    expect(again.status).toBe(200);
    expect(profiles()).toHaveLength(1);
    expect(mine()!.pseudo).toBe("Awa95");
    expect(h.world.tables.charter_acceptances).toHaveLength(1);
    expect(h.emails).toHaveLength(1);
  });

  test("sans nom connu, prénom et nom sont obligatoires", async () => {
    const { POST } = await import("./route");
    const res = await POST(post({ ...BODY, firstName: "", lastName: "" }));
    expect(res.status).toBe(400);
    expect(profiles()).toHaveLength(0);
  });
});

describe("POST /api/auth/google-onboarding : fiche existante", () => {
  const existing = (extra: Row) => h.world.tables.profiles.push({
    id: ME, email: "awa@exemple.com", name: "Awa Mballa", status: "pending",
    profile_photos: ["ancien/photo.jpg"], selfie_url: "ancien/selfie.jpg", selfie_verified: true,
    avatar_url: "/avatars/femme-1.webp", marriage_vision: ["priere"], phone: "+237690123456", ...extra,
  });

  test("n'écrase jamais photos, selfie, avatar, valeurs ni téléphone par du vide", async () => {
    existing({});
    const { POST } = await import("./route");
    const { selfiePath: _s, profilePhotoPaths: _p, phone: _ph, firstName: _f, lastName: _l, ...partial } = BODY;
    const res = await POST(post(partial));
    expect(res.status).toBe(200);
    expect(mine()).toMatchObject({
      profile_photos: ["ancien/photo.jpg"], selfie_url: "ancien/selfie.jpg", selfie_verified: true,
      avatar_url: "/avatars/femme-1.webp", marriage_vision: ["priere"], phone: "+237690123456", name: "Awa Mballa",
    });
  });

  test("membre approuvé : reste approuvé, redirigé vers le questionnaire", async () => {
    existing({ status: "approved", gender: "femme", country: "Cameroun", city: "Douala" });
    const { POST } = await import("./route");
    const body = await (await POST(post(BODY))).json();
    expect(body).toMatchObject({ status: "approved", next: "/onboarding" });
    expect(mine()!.status).toBe("approved");
    expect(h.emails).toHaveLength(0);
  });

  test("jamais « approved » attribué : une fiche en attente le reste", async () => {
    existing({});
    const { POST } = await import("./route");
    await POST(post({ ...BODY, status: "approved" }));
    expect(mine()!.status).toBe("pending");
  });

  test.each(["rejected", "suspended"])("compte %s : refusé (403), fiche inchangée", async (status) => {
    existing({ status, pseudo: "Ancien" });
    const { POST } = await import("./route");
    const res = await POST(post(BODY));
    expect(res.status).toBe(403);
    expect(mine()).toMatchObject({ status, pseudo: "Ancien" });
  });

  test("numéro déjà utilisé par un autre profil : 409, rien d'enregistré", async () => {
    existing({ phone: null, pseudo: "Ancien" });
    h.world.tables.profiles.push({ id: OTHER, phone: "+237690123456", pseudo: "Autre" });
    const { POST } = await import("./route");
    const res = await POST(post(BODY));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("phone_taken");
    expect(mine()!.pseudo).toBe("Ancien");
  });
});

describe("POST /api/auth/google-onboarding : sécurité", () => {
  test("un user_id envoyé dans le corps est ignoré : seule la fiche du jeton change", async () => {
    h.world.tables.profiles.push({ id: OTHER, status: "approved", pseudo: "Victime", name: "V" });
    const { POST } = await import("./route");
    await POST(post({ ...BODY, user_id: OTHER, id: OTHER, userId: OTHER }));
    expect(profiles().find((p) => p.id === OTHER)).toMatchObject({ pseudo: "Victime", status: "approved" });
    expect(mine()).toBeDefined();
  });

  test("sans jeton valide : 401", async () => {
    h.world.validTokens = ["autre"];
    const { POST } = await import("./route");
    expect((await POST(post(BODY))).status).toBe(401);
    expect(profiles()).toHaveLength(0);
  });

  test("compte coach : refusé, aucune fiche membre créée", async () => {
    h.world.tables.coach_accounts.push({ user_id: ME, active: true });
    const { POST } = await import("./route");
    const res = await POST(post(BODY));
    expect(res.status).toBe(403);
    expect(profiles()).toHaveLength(0);
  });

  test("moins de 18 ans : refusé", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ ...BODY, birthDate: "2015-01-01" }))).status).toBe(400);
  });
});
