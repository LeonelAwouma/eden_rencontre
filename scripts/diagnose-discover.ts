/**
 * Diagnostic de l'onglet « Découvrir » : pourquoi un membre ne voit aucun profil.
 * LECTURE SEULE : aucune écriture en base.
 *
 * Reproduit la liste de l'application (src/app/dashboard/page.tsx → loadSocial) :
 *   membres visibles (status approved + account_type member, comme la RLS profiles_select)
 *   → 200 profils modifiés le plus récemment (listMembers) → sexe opposé
 *   → filterAndRankByReciprocalMatch (score mutuel ≥ MIN_VISIBLE_MATCH_SCORE).
 * Le score est calculé par le même moteur (computeDisplayMatch) et les mêmes colonnes (member-row.ts).
 *
 * Usage :  npx jiti scripts/diagnose-discover.ts                → membres ayant terminé le pilier 1
 *          npx jiti scripts/diagnose-discover.ts --all-lessons  → seulement ceux qui ont tout terminé
 *          npx jiti scripts/diagnose-discover.ts <e-mail>       → un membre précis
 * Nécessite NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env.local.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { FULL_PROFILE_COLS, mapRow } from "../src/lib/member-row";
import { ADMIN_SYSTEM_EMAIL } from "../src/lib/admin-system-shared";
import { computeDisplayMatch, toEdenProfile } from "../src/lib/matching/adapter";
import { checkMatch } from "../src/lib/matching/engine";
import { DEFAULT_CONFIG, MIN_VISIBLE_MATCH_SCORE } from "../src/lib/matching/config";
import { PILLAR_LESSON_SLUGS } from "../src/lib/formation/structure";

// ── Environnement (.env.local) ──────────────────────────────────────────────
for (const line of readFileSync(join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis dans .env.local"); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });

const args = process.argv.slice(2);
const emailArg = args.find((a) => a.includes("@"));
const allLessons = args.includes("--all-lessons");
const PILLAR_ONE = PILLAR_LESSON_SLUGS[1];
const ALL_SLUGS = Object.values(PILLAR_LESSON_SLUGS).flat();
const WINDOW = 200; // limite de listMembers (src/lib/social.ts)

const COLS = `${FULL_PROFILE_COLS}, questionnaire, formation_completed, status, account_type, updated_at`;

async function fetchAll(): Promise<any[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("profiles").select(COLS).order("updated_at", { ascending: false }).range(from, from + 999);
    if (error) { console.error("Lecture de profiles échouée :", error.message); process.exit(1); }
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Libellé discret : initiale du pseudo + début de l'identifiant (pas d'e-mail ni de nom complet). */
const label = (r: any) => `${String(r.pseudo || r.name || "?").trim().slice(0, 1).toUpperCase()}. (${String(r.id).slice(0, 8)})`;
const opposite = (g: string | null) => (g === "homme" ? "femme" : g === "femme" ? "homme" : null);

async function main() {
  const rows = await fetchAll();
  const visible = rows.filter((r) => r.status === "approved" && r.account_type === "member" && r.email !== ADMIN_SYSTEM_EMAIL);
  console.log(`Profils : ${rows.length} au total, ${visible.length} membres approuvés visibles.`);
  const byGender = visible.reduce<Record<string, number>>((acc, r) => { acc[r.gender ?? "(vide)"] = (acc[r.gender ?? "(vide)"] ?? 0) + 1; return acc; }, {});
  console.log("Répartition par genre :", byGender, "\n");

  const targets = emailArg
    ? rows.filter((r) => String(r.email || "").toLowerCase() === emailArg.toLowerCase())
    : visible.filter((r) => {
        const done: string[] = Array.isArray(r.formation_completed) ? r.formation_completed : [];
        return (allLessons ? ALL_SLUGS : PILLAR_ONE).every((s) => done.includes(s));
      });
  if (targets.length === 0) { console.log("Aucun membre ciblé."); return; }

  const failureCounts: Record<string, number> = {};
  for (const me of targets) {
    const done: string[] = Array.isArray(me.formation_completed) ? me.formation_completed : [];
    const meInput = { ...mapRow(me), questionnaire: me.questionnaire || {} };
    const meProfile = toEdenProfile(meInput);
    const want = opposite(me.gender);
    // Fenêtre de l'application : 200 profils les plus récents hors soi, AVANT le filtre de genre.
    const windowIds = new Set(visible.filter((r) => r.id !== me.id).slice(0, WINDOW).map((r) => r.id));
    const pool = visible.filter((r) => r.id !== me.id && (want ? r.gender === want : true));

    let above = 0, below = 0, unknown = 0, excluded = 0, aboveOutsideWindow = 0;
    let best = -1;
    const localFailures: Record<string, number> = {};
    for (const r of pool) {
      const other = mapRow(r);
      const { score } = computeDisplayMatch(meInput, other);
      if (score === null) { unknown++; continue; }
      const result = checkMatch(meProfile, toEdenProfile(other), DEFAULT_CONFIG);
      const fails = [...result.compatibility_a_to_b.hard_filter_failures, ...result.compatibility_b_to_a.hard_filter_failures];
      if (fails.length > 0) {
        excluded++;
        for (const f of new Set(fails.map((x) => x.field))) { localFailures[f] = (localFailures[f] ?? 0) + 1; failureCounts[f] = (failureCounts[f] ?? 0) + 1; }
        continue;
      }
      best = Math.max(best, score);
      if (score >= MIN_VISIBLE_MATCH_SCORE) { above++; if (!windowIds.has(r.id)) aboveOutsideWindow++; }
      else below++;
    }
    const qKeys = Object.keys(me.questionnaire || {}).length;
    console.log(`── ${label(me)} · genre ${me.gender ?? "(vide)"} · ${done.length}/${ALL_SLUGS.length} leçons · questionnaire : ${qKeys} réponses`);
    console.log(`   candidats du sexe opposé : ${pool.length}`);
    console.log(`   visibles (≥ ${MIN_VISIBLE_MATCH_SCORE} %) : ${above - aboveOutsideWindow}${aboveOutsideWindow ? `  (+${aboveOutsideWindow} ≥ ${MIN_VISIBLE_MATCH_SCORE} % HORS des ${WINDOW} récents → masqués à tort)` : ""}`);
    console.log(`   sous le seuil : ${below} · questionnaire vide (masqués) : ${unknown} · exclus : ${excluded}${excluded ? ` ${JSON.stringify(localFailures)}` : ""}`);
    console.log(`   meilleur score : ${best >= 0 ? `${best} %` : "—"}\n`);
  }
  if (Object.keys(failureCounts).length) console.log("Exclusions (tous membres ciblés) :", failureCounts);
}

main().catch((e) => { console.error(e); process.exit(1); });
