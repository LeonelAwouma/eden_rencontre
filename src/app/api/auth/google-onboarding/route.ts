import { NextRequest, NextResponse, after } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { isValidE164 } from "@/lib/geo";
import { normalizeGender } from "@/lib/verses";
import { isAdultBirthDate } from "@/lib/registration-rules";
import { reportRegistrationFailure } from "@/lib/registration-incident";
import { sendRegistrationReceivedEmail } from "@/lib/email";
import { readRegistrationSelfie, discardLivenessFrames, resolveRegistrationAvatar } from "@/lib/registration-media";
import { captureReferral, REFERRAL_COOKIE } from "@/lib/referrals";
import { refuseCoachSession } from "@/lib/coach/guard";
import { publicCityLabel } from "@/lib/geo/public-label";
import { saveMemberLocation } from "@/lib/geo/member-location-server";
import { nextAfterCompletion } from "@/lib/registration-completion";

export const maxDuration = 60;

/**
 * POST /api/auth/google-onboarding — finalisation de l'inscription d'un compte
 * DÉJÀ authentifié, quel que soit son fournisseur : Google, mais aussi un compte
 * e-mail/mot de passe sans fiche ou à la fiche incomplète (parcours
 * /onboarding/complete-registration, règles : src/lib/registration-completion.ts).
 *
 * Sécurité :
 *  - identité lue uniquement dans le jeton (en-tête Bearer ou cookie de session),
 *    jamais dans le corps : un `user_id` envoyé est ignoré ;
 *  - aucun compte Auth créé : la fiche `profiles` porte l'id du jeton ;
 *  - coach refusé ; compte rejeté ou suspendu refusé (décision de l'admin) ;
 *  - statut conservé (jamais `approved` attribué ici ; `pending` pour une fiche créée) ;
 *  - idempotente : rejouer l'envoi met à jour la même fiche, sans rien dupliquer ;
 *  - n'écrase jamais une information existante par une valeur vide (photos, selfie,
 *    avatar, valeurs, téléphone, nom).
 */
const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return s.length >= 1 && s.length <= max && !/[<>"]/.test(s) ? s : null;
};
const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      pseudo,
      gender,
      birthDate,
      discoverySource,
      civilStatus,
      region,
      country,
      city,
      marriageVision,
      charterAuthorizeVerification,
      charterCommitRespectful,
      charterAcceptFull,
      phone,
    } = body;

    // Get the authenticated user from the Authorization header or cookie
    const db = getSupabaseAdmin();

    let userId: string | null = null;

    // Priority 1: Authorization header (Bearer token)
    const authHeader = request.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.substring(7);
      const { data: { user } } = await db.auth.getUser(token);
      if (user) userId = user.id;
    }

    // Priority 2: Extract from Supabase cookies
    if (!userId) {
      const allCookies = request.cookies.getAll();

      // Strategy A: Look for Supabase v2 SSR split cookies (sb-<ref>-auth-token.0 / .1)
      const authCookiePrefix = allCookies.find((c) =>
        c.name.startsWith("sb-") && c.name.includes("-auth-token")
      );

      if (authCookiePrefix) {
        // Get the base name (without .0 or .1 suffix)
        const baseName = authCookiePrefix.name.replace(/\.\d+$/, "");
        const part0 = request.cookies.get(`${baseName}.0`)?.value;
        const part1 = request.cookies.get(`${baseName}.1`)?.value;
        const baseValue = request.cookies.get(baseName)?.value;

        // Try to reconstruct the full cookie value
        const fullValue = [part0, part1].filter(Boolean).join("") || baseValue || "";

        if (fullValue) {
          try {
            const parsed = JSON.parse(fullValue);
            if (parsed.access_token) {
              const { data: { user } } = await db.auth.getUser(parsed.access_token);
              if (user) userId = user.id;
            }
          } catch {
            // If not valid JSON, try the raw value as a token itself
            try {
              const { data: { user } } = await db.auth.getUser(fullValue);
              if (user) userId = user.id;
            } catch {
              // Not a valid token
            }
          }
        }
      }

      // Strategy B: Look for simple sb-access-token / supabase-auth-token cookies
      if (!userId) {
        const simpleToken = request.cookies.get("sb-access-token")?.value
          || request.cookies.get("supabase-auth-token")?.value;
        if (simpleToken) {
          try {
            const { data: { user } } = await db.auth.getUser(simpleToken);
            if (user) userId = user.id;
          } catch {
            // Not a valid token
          }
        }
      }
    }

    if (!userId) {
      return NextResponse.json(
        { error: "Session expirée. Veuillez vous reconnecter." },
        { status: 401 }
      );
    }

    // Un coach ne passe jamais par l'inscription membre (profil matrimonial, charte, photos).
    const coachRefusal = await refuseCoachSession(db, userId);
    if (coachRefusal) return coachRefusal;

    // Fiche existante : décide du statut, des champs obligatoires et de ce qu'on n'écrase pas.
    const { data: existingProfile, error: existingError } = await db.from("profiles")
      .select("status, name, first_name, last_name, profile_photos, selfie_url, avatar_url, marriage_vision, gender, country, city")
      .eq("id", userId).maybeSingle();
    if (existingError) {
      await reportRegistrationFailure("google_profile_save", existingError.message, { userId, flow: "google" });
      return NextResponse.json({ error: "Vérification du compte impossible. Réessayez dans un instant." }, { status: 503 });
    }
    const existing = (existingProfile ?? null) as Record<string, unknown> | null;
    const currentStatus = typeof existing?.status === "string" ? existing.status : undefined;
    // Décision de l'admin : un compte refusé ou suspendu ne la contourne pas en « complétant » son profil.
    if (currentStatus === "rejected" || currentStatus === "suspended") {
      return NextResponse.json({ error: currentStatus, code: currentStatus }, { status: 403 });
    }
    let existingPhone: string | null = null;
    {
      const { data: phoneRow, error: phoneReadError } = await db.from("profiles").select("phone").eq("id", userId).maybeSingle();
      existingPhone = phoneReadError ? null : ((phoneRow as { phone?: string | null } | null)?.phone ?? null);
    }

    // Numéro au format international (+237…) : obligatoire s'il n'est pas déjà connu.
    const cleanPhone = isValidE164(phone) ? phone : null;
    if (phone !== undefined && phone !== null && phone !== "" && !cleanPhone) {
      return NextResponse.json({ error: "Numéro de téléphone invalide." }, { status: 400 });
    }
    if (!cleanPhone && !existingPhone) {
      return NextResponse.json({ error: "Numéro de téléphone invalide." }, { status: 400 });
    }

    // Photos et selfie : déposés par le navigateur dans le stockage privé
    // (src/lib/registration-media.ts). Aucune comparaison automatique :
    // le compte est enregistré « selfie à comparer » et l'admin compare lui-même
    // le selfie aux photos depuis la fiche du membre (SelfieCheckPanel).
    const registration = readRegistrationSelfie(body);

    // Pseudonyme public (le vrai nom Google reste réservé à l'admin)
    const cleanPseudo = typeof pseudo === "string" ? pseudo.trim() : "";
    if (cleanPseudo.length < 2 || cleanPseudo.length > 30 || /[<>"]/.test(cleanPseudo)) {
      return NextResponse.json(
        { error: "Le pseudonyme doit contenir entre 2 et 30 caractères." },
        { status: 400 }
      );
    }

    // Prénom et nom : demandés seulement si le compte n'a encore aucun nom.
    const firstName = cleanText(body.firstName, 60);
    const lastName = cleanText(body.lastName, 60);
    const hasName = filled(existing?.name) || filled(existing?.first_name) || filled(existing?.last_name);
    if (!hasName && (!firstName || !lastName)) {
      return NextResponse.json({ error: "Veuillez indiquer votre prénom et votre nom." }, { status: 400 });
    }

    // Validate required fields
    if (!gender || !birthDate || !civilStatus || !region || !country || !city) {
      return NextResponse.json(
        { error: "Veuillez remplir tous les champs obligatoires." },
        { status: 400 }
      );
    }

    // Ville détaillée → member_locations seulement. profiles.city et user_metadata.city ne reçoivent que
    // l'étiquette publique conforme au consentement d'affichage (« none » par défaut).
    const regLocation: Record<string, unknown> =
      body.location && typeof body.location === "object" ? (body.location as Record<string, unknown>) : {};
    // La ville est toujours affichée sur le profil (aucun réglage d'affichage).
    const regDisplayLevel = "city" as const;
    const publicCity = publicCityLabel(typeof city === "string" ? city : null, regDisplayLevel);

    // Validate age (minimum 18) — et une date bien formée (AAAA-MM-JJ)
    if (!isAdultBirthDate(birthDate)) {
      return NextResponse.json(
        { error: "Vous devez avoir au moins 18 ans pour rejoindre Garden of Alliance." },
        { status: 400 }
      );
    }
    const cleanGender = normalizeGender(gender);
    if (!cleanGender) {
      return NextResponse.json({ error: "Veuillez indiquer si vous êtes un homme ou une femme." }, { status: 400 });
    }
    const cleanMarriageVision = Array.isArray(marriageVision) ? marriageVision.filter((v) => typeof v === "string") : [];

    // Un numéro = un profil (index profiles_phone_unique_idx) : alerte claire au lieu d'un échec silencieux.
    if (cleanPhone && cleanPhone !== existingPhone) {
      const { data: phoneConflict } = await db.from("profiles").select("id").eq("phone", cleanPhone).neq("id", userId).limit(1).maybeSingle();
      if (phoneConflict) {
        return NextResponse.json({ error: "Un compte existe déjà avec ce numéro de téléphone.", code: "phone_taken" }, { status: 409 });
      }
    }

    // Unicité du pseudonyme (insensible à la casse), en excluant le compte de
    // l'appelant lui-même (userId résolu ci-dessus depuis sa propre session,
    // jamais depuis un champ du corps de la requête) : un membre qui reprend une
    // inscription Google interrompue et resoumet son propre pseudo ne doit pas
    // se voir répondre « déjà pris » par lui-même. Retour anticipé non bloquant ;
    // l'index unique profiles_pseudo_unique_idx reste la garantie définitive.
    {
      const { data: pseudoConflict } = await db.from("profiles").select("id").ilike("pseudo", cleanPseudo).neq("id", userId).limit(1).maybeSingle();
      if (pseudoConflict) {
        return NextResponse.json({ error: "Ce pseudonyme est déjà utilisé." }, { status: 409 });
      }
    }

    // Photo publique choisie à l'inscription (même règle que /api/auth/register).
    const chosenAvatarUrl = await resolveRegistrationAvatar(db, body, registration.media, cleanGender);

    // Save charter acceptance if all accepted
    if (charterAuthorizeVerification && charterCommitRespectful && charterAcceptFull) {
      const ip = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || null;
      const ua = request.headers.get("user-agent") || null;
      await db.from("charter_acceptances").upsert(
        {
          user_id: userId,
          authorize_verification: true,
          commit_respectful_conversations: true,
          accept_full_charter: true,
          accepted_at: new Date().toISOString(),
          ip_address: ip,
          user_agent: ua,
          charter_version: "v1.0",
        },
        { onConflict: "user_id" }
      );
    }

    // Un compte déjà traité par l'admin (approuvé) garde son statut : compléter son
    // profil ne doit pas le rétrograder. Une fiche créée ici naît « en attente ».
    // Jamais « approved » attribué par cette route.
    const status = currentStatus || "pending";
    // Profil de base (genre/pays/ville) qui devient complet maintenant : seul cas où
    // l'e-mail « inscription reçue » part (un renvoi du formulaire n'en renvoie pas).
    const baseWasComplete = !!existing && filled(existing.gender) && filled(existing.country) && filled(existing.city);

    // Update the profile with the collected information
    // Note: discovery_source is stored in auth metadata only (column may not exist in profiles table)
    // onboarding_completed n'est PAS touché : il concerne le questionnaire, rempli ensuite.
    // Rien n'est écrasé par du vide : photos, selfie, avatar et valeurs ne s'écrivent que s'ils sont fournis.
    const profileData: Record<string, any> = {
      pseudo: cleanPseudo,
      gender: cleanGender,
      birth_date: birthDate,
      civil_status: civilStatus,
      region: region,
      country: country,
      city: publicCity,
      status,
      ...(cleanMarriageVision.length > 0 ? { marriage_vision: cleanMarriageVision } : {}),
      // Nouveau selfie : verdict de comparaison remis à zéro (l'admin le compare à nouveau).
      ...(registration.selfieRef ? { selfie_url: registration.selfieRef, selfie_verified: false, selfie_verification_score: 0 } : {}),
      ...(registration.photoRefs.length > 0 ? { profile_photos: registration.photoRefs } : {}),
      ...(chosenAvatarUrl ? { avatar_url: chosenAvatarUrl } : {}),
      ...(firstName ? { first_name: firstName } : {}),
      ...(lastName ? { last_name: lastName } : {}),
      ...(firstName && lastName ? { name: `${firstName} ${lastName}` } : {}),
      updated_at: new Date().toISOString(),
    };

    // Pas de ligne dans profiles (déclencheur absent lors de la création du
    // compte, ou profil supprimé) : un `update` ne toucherait aucune ligne SANS
    // renvoyer d'erreur, et l'inscription semblerait réussie alors que rien
    // n'est enregistré. On crée donc la ligne explicitement, avec l'id du jeton.
    let profileError: { code?: string; message: string } | null = null;
    const updateExisting = async () => {
      ({ error: profileError } = await db.from("profiles").update(profileData).eq("id", userId));
    };
    if (existing) {
      await updateExisting();
    } else {
      const { data: { user: authUser } } = await db.auth.admin.getUserById(userId);
      const meta = authUser?.user_metadata || {};
      const authEmail = authUser?.email || null;
      ({ error: profileError } = await db.from("profiles").insert({
        selfie_verified: false,
        selfie_verification_score: 0,
        profile_photos: [],
        ...profileData,
        id: userId,
        email: authEmail,
        name: profileData.name || meta.name || meta.full_name || (authEmail ? authEmail.split("@")[0] : cleanPseudo),
        avatar_url: chosenAvatarUrl || meta.avatar_url || meta.picture || null,
        onboarding_completed: false,
        created_at: new Date().toISOString(),
      }));
      // Envoi rejoué en même temps (double clic, deux onglets) : la fiche vient d'être
      // créée par l'autre requête. On la met à jour au lieu d'échouer — idempotent.
      const pe = profileError as { code?: string; message: string } | null;
      if (pe?.code === "23505" && /pkey|profiles_pkey|\bid\b/i.test(pe.message)) await updateExisting();
    }

    // Téléphone : colonne profiles.phone (20261002_profiles_phone.sql), écrite à part pour qu'une
    // base sans la colonne ne bloque pas l'inscription. Unicité déjà vérifiée plus haut.
    if (!profileError && cleanPhone && cleanPhone !== existingPhone) {
      const { error: phoneError } = await db.from("profiles").update({ phone: cleanPhone }).eq("id", userId);
      if (phoneError?.code === "23505") {
        return NextResponse.json({ error: "Un compte existe déjà avec ce numéro de téléphone.", code: "phone_taken" }, { status: 409 });
      }
      if (phoneError) console.warn("[inscription] téléphone non enregistré:", phoneError.message);
    }

    if (profileError) {
      console.error("[Google Onboarding] Profile save error:", profileError.message);
      // Course gagnée par l'index unique profiles_pseudo_unique_idx : le contrôle
      // anticipé ci-dessus ne l'empêche pas totalement, c'est l'index qui tranche.
      if (profileError.code === "23505" && /pseudo/i.test(profileError.message)) {
        return NextResponse.json({ error: "Ce pseudonyme est déjà utilisé." }, { status: 409 });
      }
      await reportRegistrationFailure("google_profile_save", profileError.message, { userId, flow: "google" });
      return NextResponse.json(
        { error: "Erreur lors de la mise à jour du profil. L'équipe a été prévenue ; réessayez dans quelques minutes." },
        { status: 500 }
      );
    }

    // Localisation structurée (privée) : jamais bloquante pour l'inscription.
    try {
      const loc = await saveMemberLocation(db, userId, {
        ...regLocation,
        country,
        city: typeof city === "string" ? city : null,
        displayLevel: regDisplayLevel,
      });
      if (!loc.ok) console.error("[Google Onboarding] localisation non enregistrée:", loc.error);
    } catch (locErr) {
      console.error("[Google Onboarding] localisation non enregistrée:", locErr);
    }

    // Capture du parrainage — appel de secours (défense en profondeur) : la
    // capture principale se fait dès l'atterrissage sur cette page (voir
    // complete-registration/page.tsx), bien avant que ce formulaire ne soit
    // soumis. Idempotent (nonce à usage unique + index unique referred_user_id)
    // : ce second appel ne recrée rien si le premier a déjà réussi.
    {
      const nonce = request.cookies.get(REFERRAL_COOKIE)?.value;
      if (nonce) await captureReferral(db, nonce, userId);
    }

    // Rafale de l'ancien formulaire (preuve de présence automatique, abandonnée) : non conservée.
    const verifiedUserId = userId;
    after(() => discardLivenessFrames(db, registration));

    // Also update user metadata in Supabase Auth so mapSupabaseUser works correctly
    const { error: metaError } = await db.auth.admin.updateUserById(userId, {
      user_metadata: {
        pseudo: cleanPseudo,
        gender: cleanGender,
        birthDate,
        discoverySource,
        civilStatus,
        region,
        country,
        city: publicCity,
        marriageVision: cleanMarriageVision,
        ...(chosenAvatarUrl ? { avatar_url: chosenAvatarUrl } : {}),
      },
    });

    if (metaError) {
      console.warn("[Google Onboarding] Could not update auth metadata:", metaError.message);
      // Non-critical: profile is already saved in the profiles table
    }

    // Send confirmation email (« inscription reçue ») — seulement pour un compte en attente de validation.
    // Après la réponse : le membre n'attend pas le serveur d'e-mail.
    if (status === "pending" && !baseWasComplete) after(async () => {
      try {
        const { data: { user: authUser } } = await db.auth.admin.getUserById(verifiedUserId);
        const userEmail = authUser?.email || "";
        const userName = authUser?.user_metadata?.name || authUser?.user_metadata?.full_name || userEmail.split("@")[0];
        if (userEmail) {
          await sendRegistrationReceivedEmail(userEmail, userName);
        }
      } catch (emailErr) {
        console.warn("[Google Onboarding] Could not send confirmation email:", emailErr);
        // Non-critical: profile is already saved
      }
    });

    // Issue de secours « Je n'arrive pas à importer mes photos » : l'admin les importera
    // (Admin → Import de fichiers) une fois reçues du membre.
    if (body.photosDeferred === true && registration.photoRefs.length === 0) {
      try {
        await db.from("admin_notifications").insert({
          type: "user",
          title: "Photos à importer",
          message: `${cleanPseudo} (inscription Google) n'a pas réussi à importer ses photos et a complété son profil sans. Importez-les dès que vous les recevez.`,
          link: `/admin/photos?user=${userId}`,
          metadata: { user_id: userId, pseudo: cleanPseudo, flow: "google", photos_deferred: true },
        });
      } catch (notifErr) {
        console.error("[Google Onboarding] photos-deferred notification:", notifErr);
      }
    }

    return NextResponse.json({
      ok: true,
      status,
      next: nextAfterCompletion(status),
      message: "Profil complété avec succès.",
    });
  } catch (error) {
    console.error("[Google Onboarding] API error:", error);
    await reportRegistrationFailure("unexpected", error instanceof Error ? error.message : String(error), { flow: "google" });
    return NextResponse.json(
      { error: "Erreur interne du serveur." },
      { status: 500 }
    );
  }
}