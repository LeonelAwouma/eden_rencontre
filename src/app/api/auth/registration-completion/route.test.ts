import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeDb, newWorld, type FakeWorld } from "@/test-utils/fake-db";

const h = vi.hoisted(() => ({ world: null as unknown as FakeWorld }));
vi.mock("@/lib/supabase-admin", () => ({ getSupabaseAdmin: () => createFakeDb(h.world) }));

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const get = (token: string | null = "jeton", query = "") => new NextRequest(`http://x/api/auth/registration-completion${query}`, {
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

beforeEach(() => {
  h.world = newWorld();
  h.world.user = { id: ME, email: "awa@exemple.com" };
  h.world.validTokens = ["jeton"];
  h.world.authUsers = {
    [ME]: { id: ME, email: "awa@exemple.com", user_metadata: { name: "Awa Mballa", gender: "femme", city: "Kribi" }, app_metadata: { provider: "email" } },
  };
  h.world.tables = { profiles: [], coach_accounts: [], charter_acceptances: [] };
});

describe("GET /api/auth/registration-completion", () => {
  test("sans jeton ou jeton inconnu : 401", async () => {
    const { GET } = await import("./route");
    expect((await GET(get(null))).status).toBe(401);
    expect((await GET(get("faux"))).status).toBe(401);
  });

  test("compte Auth sans fiche : tout à compléter, préremplissage depuis les métadonnées", async () => {
    const { GET } = await import("./route");
    const res = await GET(get());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      status: "pending", hasProfile: false, needsCompletion: true, email: "awa@exemple.com", next: "/register/pending",
      steps: ["identity", "essentials", "verification", "review"],
    });
    expect(body.prefill).toMatchObject({ firstName: "Awa", lastName: "Mballa", gender: "femme", city: "Kribi" });
  });

  test("profiles fait foi sur les métadonnées ; téléphone découpé indicatif + numéro", async () => {
    h.world.tables.profiles.push({
      id: ME, status: "pending", name: "Awa Mballa", pseudo: "Awa", gender: "femme", birth_date: "1995-11-03",
      civil_status: null, country: "Cameroun", city: "Douala", phone: "+237690123456", profile_photos: [], selfie_url: null,
    });
    const { GET } = await import("./route");
    const body = await (await GET(get())).json();
    expect(body.prefill).toMatchObject({ city: "Douala", phoneIso: "CM", phoneLocal: "690123456", region: "Afrique" });
    expect(body.gaps.essentials).toEqual(["civilStatus"]);
    expect(body.steps).toEqual(["essentials", "verification", "review"]);
  });

  test("seul son propre état est lu, même avec un identifiant dans l'adresse", async () => {
    h.world.tables.profiles.push({ id: OTHER, status: "approved", pseudo: "Autre", name: "Autre" });
    const { GET } = await import("./route");
    const body = await (await GET(get("jeton", `?user_id=${OTHER}`))).json();
    expect(body.hasProfile).toBe(false);
    expect(body.prefill.pseudo).toBe("");
  });

  test.each(["rejected", "suspended"])("compte %s : 403 bloqué", async (status) => {
    h.world.tables.profiles.push({ id: ME, status });
    const { GET } = await import("./route");
    const res = await GET(get());
    expect(res.status).toBe(403);
    expect((await res.json()).blocked).toBe(status);
  });

  test("coach : jamais traité comme un membre incomplet", async () => {
    h.world.tables.coach_accounts.push({ user_id: ME, active: true });
    const { GET } = await import("./route");
    expect(await (await GET(get())).json()).toEqual({ coach: true });
  });
});
