/**
 * GET /api/auth/registration-completion — ce qu'il reste à renseigner pour le
 * compte connecté (parcours /onboarding/complete-registration, page d'attente).
 *
 * Identité lue UNIQUEMENT dans le jeton (Authorization: Bearer), jamais dans
 * un paramètre : on ne peut consulter que son propre état. Ouverte aux comptes
 * non approuvés (c'est leur inscription), refusée aux comptes rejetés ou
 * suspendus, et sans objet pour un coach.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { loadCompletionState } from "@/lib/registration-completion-server";

export async function GET(request: NextRequest) {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return NextResponse.json({ error: "Session expirée. Veuillez vous reconnecter." }, { status: 401 });

  const db = getSupabaseAdmin();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return NextResponse.json({ error: "Session expirée. Veuillez vous reconnecter." }, { status: 401 });

  const state = await loadCompletionState(db, data.user.id);
  switch (state.kind) {
    case "coach":
      return NextResponse.json({ coach: true });
    case "blocked":
      return NextResponse.json({ blocked: state.status }, { status: 403 });
    case "error":
      return NextResponse.json({ error: "Vérification du compte impossible. Réessayez dans un instant." }, { status: 503 });
    default: {
      const { kind: _kind, ...body } = state;
      return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
    }
  }
}
