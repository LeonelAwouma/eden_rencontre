"use client";

// Authentification — Supabase Auth si configuré, sinon repli localStorage.
// Le profil (nom, ville, valeurs…) est stocké dans les métadonnées utilisateur Supabase.

import { supabase } from "./supabase";
import { loginIdentifierToEmail, realEmailOrNull } from "./phone-identity";
import { isAdultBirthDate, isRegistrationComplete, missingProfileDetails, type MissingProfileDetail } from "./registration-rules";
import { MARRIAGE_VISION_IDS, MARRIAGE_VISION_MAX, MARRIAGE_VISION_MIN } from "./questionnaire-choices";
import { performLogout, type LogoutOutcomeFacts } from "./logout-flow";
import { browserLogoutDeps } from "./logout-browser";

export interface EdenUser {
  id?: string;
  name: string;
  pseudo?: string;
  firstName?: string;
  lastName?: string;
  email: string;
  gender?: string;
  birthDate?: string; // ISO (AAAA-MM-JJ) — choisi à l'inscription, 18 ans minimum
  discoverySource?: string;
  civilStatus?: string;
  region?: string;
  country?: string;
  city?: string;
  marriageVision?: string[];
  photos?: (string | null)[];
  bio?: string;
  profession?: string;
  avatar_url?: string | null;
  createdAt?: string;
}

// Champs modifiables par l'utilisateur (email, sexe, etc. exclus — verrouillés)
export type EditableProfile = Partial<Pick<EdenUser, "name" | "pseudo" | "city" | "country" | "civilStatus" | "profession" | "bio" | "marriageVision" | "avatar_url" | "discoverySource">>;

export type RegisterInput = Omit<EdenUser, "createdAt"> & { password: string };
export type AuthResult = { ok: true; user: EdenUser } | { ok: false; error: string };

// Âge minimum requis à l'inscription.
export const MIN_AGE = 18;

// Calcule l'âge (en années) à partir d'une date de naissance ISO. null si invalide.
export function ageFromBirthDate(iso?: string | null): number | null {
  if (!iso) return null;
  const b = new Date(iso);
  if (isNaN(b.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age;
}

// ─────────────────────────────────────────────────────────────
// Supabase
// ─────────────────────────────────────────────────────────────
function mapSupabaseUser(u: any): EdenUser {
  const m = (u?.user_metadata as Record<string, any>) || {};
  return {
    id: u?.id,
    name: m.name || m.full_name || (realEmailOrNull(u?.email) ? String(u.email).split("@")[0] : "Membre"),
    pseudo: m.pseudo,
    firstName: m.firstName,
    lastName: m.lastName,
    email: realEmailOrNull(u?.email) || "", // jamais l'adresse technique d'un compte « téléphone seul »
    gender: m.gender,
    birthDate: m.birthDate,
    discoverySource: m.discoverySource,
    civilStatus: m.civilStatus,
    region: m.region,
    country: m.country,
    city: m.city,
    marriageVision: m.marriageVision,
    bio: m.bio,
    profession: m.profession,
    avatar_url: m.avatar_url,
    createdAt: u?.created_at,
  };
}

function translateError(message: string): string {
  if (/Email not confirmed/i.test(message)) return "Votre email n'est pas encore confirmé.";
  if (/Invalid login credentials/i.test(message)) return "Email ou mot de passe incorrect.";
  if (/already registered|already exists/i.test(message)) return "Un compte existe déjà avec cet email.";
  if (/Password should be at least/i.test(message)) return "Le mot de passe doit contenir au moins 6 caractères.";
  return message;
}

// ─────────────────────────────────────────────────────────────
// Repli localStorage
// ─────────────────────────────────────────────────────────────
const USERS_KEY = "eden_users";
const SESSION_KEY = "eden_session";

type LocalUser = EdenUser & { password: string };

function readUsers(): LocalUser[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    return raw ? (JSON.parse(raw) as LocalUser[]) : [];
  } catch {
    return [];
  }
}

function writeUsers(users: LocalUser[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

// ─────────────────────────────────────────────────────────────
// API publique (asynchrone)
// ─────────────────────────────────────────────────────────────
export async function registerUser(data: RegisterInput): Promise<AuthResult> {
  const email = data.email.trim().toLowerCase();
  if (!email || !data.password) {
    return { ok: false, error: "Email et mot de passe requis." };
  }

  if (supabase) {
    const { password, photos, ...meta } = data;
    const { data: res, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { ...meta, name: data.name } },
    });
    if (error) return { ok: false, error: translateError(error.message) };
    // On déconnecte la session ouverte par signUp : l'utilisateur doit se connecter ensuite.
    await supabase.auth.signOut();
    return { ok: true, user: res.user ? mapSupabaseUser(res.user) : mapSupabaseUser({ email }) };
  }

  // Repli localStorage
  const users = readUsers();
  const { password, ...rest } = data;
  const user: LocalUser = { ...rest, email, password, createdAt: new Date().toISOString() };
  const existing = users.find((u) => u.email === email);
  writeUsers(existing ? users.map((u) => (u.email === email ? user : u)) : [...users, user]);
  return { ok: true, user };
}

export async function loginUser(emailRaw: string, password: string): Promise<AuthResult> {
  // Adresse e-mail ou numéro de téléphone (compte « téléphone seul »).
  const email = loginIdentifierToEmail(emailRaw) ?? emailRaw.trim().toLowerCase();
  if (!email || !password) {
    return { ok: false, error: "Veuillez renseigner votre email et votre mot de passe." };
  }

  if (supabase) {
    const { data: res, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: translateError(error.message) };
    return { ok: true, user: mapSupabaseUser(res.user) };
  }

  // Repli localStorage
  const user = readUsers().find((u) => u.email === email);
  if (!user) return { ok: false, error: "Aucun compte n'est associé à cet email. Créez votre profil pour rejoindre Garden of Alliance." };
  if (user.password !== password) return { ok: false, error: "Mot de passe incorrect. Veuillez réessayer." };
  window.localStorage.setItem(SESSION_KEY, email);
  return { ok: true, user };
}

// Met à jour le profil (champs modifiables uniquement — email/sexe verrouillés).
export async function updateProfile(updates: EditableProfile): Promise<AuthResult> {
  // On ne garde que les clés définies (évite d'écraser avec undefined)
  const clean: Record<string, any> = {};
  (Object.keys(updates) as (keyof EditableProfile)[]).forEach((k) => {
    // Localisation : jamais depuis le client. Elle passe par /api/member/location, qui n'écrit dans
    // profiles / user_metadata que l'étiquette publique conforme au consentement d'affichage.
    if (k === "city" || k === "country") return;
    if (updates[k] !== undefined) clean[k] = updates[k];
  });

  if (supabase) {
    // Les métadonnées partent dans le jeton de session, joint à CHAQUE requête :
    // une image encodée (data:…) ou une valeur très longue le rendrait si lourd
    // que Supabase refuserait toutes les requêtes du membre. Elles restent
    // donc hors des métadonnées (la table profiles, elle, les reçoit).
    const meta = Object.fromEntries(Object.entries(clean).filter(([, v]) =>
      !(typeof v === "string" && (v.startsWith("data:") || v.length > 2000))));
    const { data, error } = await supabase.auth.updateUser({ data: meta });
    if (error) return { ok: false, error: translateError(error.message) };

    // Les métadonnées ne servent qu'à la session : l'admin et les autres membres
    // lisent la table profiles. On y reporte donc les mêmes champs.
    const COLUMNS: Record<string, string> = {
      name: "name", pseudo: "pseudo", civilStatus: "civil_status",
      profession: "profession", bio: "bio", marriageVision: "marriage_vision", avatar_url: "avatar_url",
      discoverySource: "discovery_source",
    };
    const row: Record<string, any> = {};
    for (const [k, v] of Object.entries(clean)) if (COLUMNS[k]) row[COLUMNS[k]] = v;
    if (data.user?.id && Object.keys(row).length) {
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq("id", data.user.id);
      if (profileError) {
        // Sans ce report, le changement n'apparaît qu'à soi (session) : ni sur
        // « Mon profil », ni pour les autres membres, ni pour l'admin. On le signale.
        console.error("[Eden] report du profil dans la table échoué:", profileError.message);
        return { ok: false, error: translateError(profileError.message) };
      }
    }
    return { ok: true, user: mapSupabaseUser(data.user) };
  }

  // Repli localStorage
  const email = window.localStorage.getItem(SESSION_KEY);
  if (!email) return { ok: false, error: "Non connecté." };
  const users = readUsers();
  const idx = users.findIndex((u) => u.email === email);
  if (idx < 0) return { ok: false, error: "Profil introuvable." };
  users[idx] = { ...users[idx], ...clean };
  writeUsers(users);
  return { ok: true, user: users[idx] };
}

/**
 * En-tête d'authentification pour les routes /api réservées aux membres : la
 * session Supabase vit dans le navigateur (localStorage), pas dans un cookie,
 * donc le serveur ne la voit que si on lui transmet le jeton.
 */
export async function authHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getSession(): Promise<EdenUser | null> {
  if (supabase) {
    const { data } = await supabase.auth.getUser();
    return data.user ? mapSupabaseUser(data.user) : null;
  }
  if (typeof window === "undefined") return null;
  const email = window.localStorage.getItem(SESSION_KEY);
  if (!email) return null;
  return readUsers().find((u) => u.email === email) ?? null;
}

export type AccountStatus = "approved" | "pending" | "rejected" | "suspended";

/** Statut du compte illisible (erreur technique) : à distinguer d'un compte en attente. */
export class AccountStatusUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountStatusUnavailableError";
  }
}

/**
 * Signale à l'admin un incident vécu par un membre (notification « Système »).
 * Volontairement SANS jeton d'authentification : le jeton peut justement être
 * la cause de la panne (trop lourd, invalide). Identité lue dans la session
 * locale, à titre indicatif. Ne lève jamais d'erreur.
 */
export async function reportIncident(kind: string, detail?: string): Promise<void> {
  try {
    if (typeof window === "undefined") return;
    const session = supabase ? (await supabase.auth.getSession()).data.session : null;
    await fetch("/api/client-incident", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        detail: (detail || "").slice(0, 500),
        userId: session?.user?.id || null,
        email: session?.user?.email || null,
        path: window.location.pathname,
      }),
      keepalive: true,
    });
  } catch { /* le signalement ne doit jamais gêner le membre */ }
}

/**
 * Statut de validation du compte connecté (profiles.status), fixé par l'admin.
 * `null` = pas de session. En cas de doute (profil absent, lecture impossible),
 * on répond "pending" : l'accès n'est jamais accordé par défaut.
 */
export async function getMyAccountStatus(): Promise<{
  status: AccountStatus; email: string; profileComplete: boolean; pseudo: string | null; sessionPseudo: string | null;
  /** Numéro de téléphone renseigné (demandé à l'inscription depuis le 2026-10-02 ; les anciens membres le complètent à l'entrée). */
  hasPhone: boolean; country: string | null; isCoach: boolean;
  /** Date de naissance, situation, valeurs, photo de profil : demandées à l'entrée s'il en manque (MemberGate). */
  missingDetails: MissingProfileDetail[];
} | null> {
  let user: EdenUser | null;
  if (supabase) {
    // Pas de session locale : vraiment déconnecté.
    const { data: { session: local } } = await supabase.auth.getSession();
    if (!local) return null;
    const { data: ud, error: ue } = await supabase.auth.getUser();
    // Jeton refusé (401/403) : session expirée ou révoquée → reconnexion.
    // Toute autre erreur (jeton trop lourd → 400/431, panne, réseau) n'est PAS
    // une déconnexion : on la signale au lieu de renvoyer le membre en boucle.
    if (ue && ue.status !== 401 && ue.status !== 403) {
      void reportIncident("session_check_failed", `${ue.status ?? "réseau"} ${ue.message}`);
      throw new AccountStatusUnavailableError(ue.message);
    }
    user = ud.user ? mapSupabaseUser(ud.user) : null;
  } else {
    user = await getSession();
  }
  if (!user) return null;
  const email = user.email || "";
  // Repli localStorage (sans Supabase) : pas de validation admin possible.
  const sessionPseudo = user.pseudo?.trim() || null;
  if (!supabase || !user.id) return { status: "approved", email, profileComplete: true, pseudo: sessionPseudo, sessionPseudo, hasPhone: true, country: null, isCoach: false, missingDetails: [] };
  const [{ data, error }, phoneRes, noPhotoRes] = await Promise.all([
    supabase.from("profiles").select("status, gender, country, city, pseudo, account_type, birth_date, civil_status, marriage_vision").eq("id", user.id).maybeSingle(),
    // Lu à part : sans la colonne (migration 20261002_profiles_phone.sql non exécutée),
    // on ne bloque personne et le reste du statut reste lisible.
    supabase.from("profiles").select("phone").eq("id", user.id).maybeSingle(),
    // Photos : on demande seulement s'il n'y en a aucune, sans les télécharger
    // (d'anciennes photos en base64 pèsent plus d'un Mo, lues à chaque page).
    supabase.from("profiles").select("id").eq("id", user.id).or("profile_photos.is.null,profile_photos.eq.{}").maybeSingle(),
  ]);
  if (error) {
    // Ne JAMAIS conclure « en attente » sur une erreur : un compte approuvé dont
    // la lecture échoue (jeton trop lourd, panne réseau…) se retrouvait renvoyé
    // vers la page d'attente, sans que personne le sache. L'appelant affiche une
    // erreur claire et l'incident est signalé à l'admin.
    console.error("[Eden] lecture du statut du compte impossible:", error.message);
    void reportIncident("account_status_unreadable", error.message);
    throw new AccountStatusUnavailableError(error.message);
  }
  const hasPhone = phoneRes.error ? true : !!(phoneRes.data as { phone?: string | null } | null)?.phone;
  const d = data as any;
  const s = d?.status;
  const status: AccountStatus = s === "approved" || s === "rejected" || s === "suspended" ? s : "pending";
  // Informations de base demandées à l'inscription. Une inscription Google qui a
  // quitté la page « Complétez votre profil » arrive ici sans elles.
  const profileComplete = isRegistrationComplete(d);
  // Pseudo public : celui du profil (lu par l'admin et les membres), pas celui de la session.
  const pseudo = typeof d?.pseudo === "string" && d.pseudo.trim() ? d.pseudo.trim() : null;
  // Lecture des photos impossible : on ne bloque personne (même règle que le téléphone).
  const hasProfilePhoto = noPhotoRes.error ? true : !noPhotoRes.data;
  const missingDetails = missingProfileDetails(d, hasProfilePhoto);
  return { status, email, profileComplete, pseudo, sessionPseudo, hasPhone, country: d?.country || null, isCoach: d?.account_type === "coach", missingDetails };
}

/** Lit un cookie non httpOnly côté client (ex. eden_ref, posé par /r/[code]). */
function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function signInWithGoogle(): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) {
    return { ok: false, error: "Connexion Google indisponible (Supabase non configuré)." };
  }
  // Redirect to complete-registration page so Google users can fill in missing profile info.
  // Le nonce de parrainage (jamais le code brut — voir src/lib/referrals.ts) est propagé en
  // `?ref=` : Supabase conserve les paramètres de requête additionnels sur `redirectTo` à
  // travers tout l'échange OAuth, sans aucune modification du mécanisme OAuth lui-même.
  const ref = readCookie("eden_ref");
  const redirectTo = typeof window !== "undefined"
    ? `${window.location.origin}/onboarding/complete-registration${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`
    : undefined;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });
  if (error) return { ok: false, error: error.message };
  // Redirection gérée par Supabase vers Google puis retour sur /onboarding/complete-registration
  return { ok: true };
}

/**
 * Déconnexion. Ne lève jamais et retourne les FAITS constatés (voir `logout-flow.ts`) : session locale effacée,
 * instructions de suppression des cookies émises, révocation serveur prouvée ou non. Un nettoyage local réussi
 * n'est jamais présenté comme une révocation confirmée ; si elle ne l'est pas, la page de connexion l'indique.
 *
 * Les cookies de session `httpOnly` ne sont pas effaçables côté navigateur ; la révocation (sessions A cookie et
 * B navigateur, scope « local » : les autres appareils restent connectés) est faite par `DELETE /api/auth/session`.
 */
export async function logout(): Promise<LogoutOutcomeFacts | null> {
  if (typeof window === "undefined") return null;
  if (!supabase) {
    window.localStorage.removeItem(SESSION_KEY);
    return null;
  }
  const facts = await performLogout(browserLogoutDeps());
  // Nettoyage de secours : l'état du client Supabase en mémoire peut être périmé → rechargement complet.
  if (facts.manualLocalCleanup) window.location.assign("/login");
  return facts;
}

// Checks whether the user's profile has all required fields filled in.
// Used to detect Google sign-in users who haven't completed their profile yet.
export function isProfileComplete(user: EdenUser | null): boolean {
  if (!user) return false;
  return !!(
    user.gender &&
    user.birthDate &&
    user.region &&
    user.country &&
    user.city
  );
}

/** Règle commune du pseudonyme public : 2 à 30 caractères, sans < > ni guillemets. */
export function isValidPseudo(pseudo: string): boolean {
  const p = pseudo.trim();
  return p.length >= 2 && p.length <= 30 && !/[<>"]/.test(p);
}

/**
 * Enregistre le pseudonyme dans le profil (lu par l'admin et les membres),
 * puis dans la session. L'échec du profil est remonté : c'est lui qui compte.
 */
/** Numéro de téléphone du membre connecté (format international E.164, ex. +237690123456). */
export async function saveMyPhone(phone: string | null): Promise<{ ok: boolean; error?: string }> {
  if (!phone || !/^\+\d{8,15}$/.test(phone)) return { ok: false, error: "Numéro invalide : vérifiez l’indicatif et le nombre de chiffres." };
  if (!supabase) return { ok: true };
  const { data: auth } = await supabase.auth.getUser();
  const id = auth.user?.id;
  if (!id) return { ok: false, error: "Session expirée. Veuillez vous reconnecter." };
  const { error } = await supabase.from("profiles").update({ phone, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: "Impossible d'enregistrer le numéro. Réessayez." };
  return { ok: true };
}

/**
 * Date de naissance, situation et valeurs du membre connecté, saisies dans la
 * fenêtre « Complétez votre profil » (MemberGate). Seuls les champs fournis
 * sont écrits ; mêmes règles qu'à l'inscription.
 */
export async function saveMyProfileDetails(details: { birthDate?: string; civilStatus?: string; marriageVision?: string[] }): Promise<{ ok: boolean; error?: string }> {
  const update: Record<string, unknown> = {};
  if (details.birthDate !== undefined) {
    if (!isAdultBirthDate(details.birthDate)) return { ok: false, error: "Date de naissance invalide (18 ans minimum)." };
    update.birth_date = details.birthDate;
  }
  if (details.civilStatus !== undefined) {
    const c = details.civilStatus.trim();
    if (c.length < 2 || c.length > 40 || /[<>"]/.test(c)) return { ok: false, error: "Situation invalide." };
    update.civil_status = c;
  }
  if (details.marriageVision !== undefined) {
    const ids = [...new Set(details.marriageVision)];
    if (ids.length < MARRIAGE_VISION_MIN || ids.length > MARRIAGE_VISION_MAX || !ids.every((id) => MARRIAGE_VISION_IDS.includes(id))) {
      return { ok: false, error: `Choisissez de ${MARRIAGE_VISION_MIN} à ${MARRIAGE_VISION_MAX} valeurs.` };
    }
    update.marriage_vision = ids;
  }
  if (Object.keys(update).length === 0) return { ok: true };
  if (!supabase) return { ok: true };
  const { data: auth } = await supabase.auth.getUser();
  const id = auth.user?.id;
  if (!id) return { ok: false, error: "Session expirée. Veuillez vous reconnecter." };
  const { error } = await supabase.from("profiles").update({ ...update, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: "Impossible d'enregistrer vos informations. Réessayez." };
  return { ok: true };
}

export async function saveMyPseudo(pseudo: string): Promise<{ ok: boolean; error?: string }> {
  const p = pseudo.trim();
  if (!isValidPseudo(p)) return { ok: false, error: "Le pseudonyme doit contenir entre 2 et 30 caractères, sans < > ni guillemets." };
  if (!supabase) {
    const res = await updateProfile({ pseudo: p });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }
  const { data: auth } = await supabase.auth.getUser();
  const id = auth.user?.id;
  if (!id) return { ok: false, error: "Session expirée. Veuillez vous reconnecter." };
  const { error } = await supabase.from("profiles").update({ pseudo: p, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: "Impossible d'enregistrer le pseudonyme. Réessayez." };
  await supabase.auth.updateUser({ data: { pseudo: p } });
  return { ok: true };
}
