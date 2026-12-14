"use client";

import { supabase } from "@/lib/supabase";
import { preparePhoto } from "@/lib/image-compress";

/**
 * Ajoute une photo de profil au membre connecté (/api/profile/photos) : réduite
 * dans le navigateur, déposée par adresse signée dans le bucket privé, puis
 * confirmée par le serveur. Utilisée par la galerie du profil et la fenêtre
 * « Complétez votre profil » (MemberGate).
 *
 * `errorKey` : clé i18n à afficher ; `error` : message du serveur, prioritaire.
 */
export async function uploadMyProfilePhoto(file: File): Promise<{ ok: true } | { ok: false; error?: string; errorKey: string }> {
  const prepared = await preparePhoto(file);
  if (!prepared.ok) return { ok: false, errorKey: prepared.reason === "heic" ? "camera.photoHeic" : "camera.photoUnsupported" };
  if (!supabase) return { ok: false, errorKey: "dashboard.toastFailed" };

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  try {
    const slotRes = await fetch("/api/profile/photos", { method: "POST", headers });
    const slot = await slotRes.json();
    if (!slotRes.ok) return { ok: false, error: slot.error, errorKey: "dashboard.toastFailed" };

    const blob = await (await fetch(prepared.dataUrl)).blob();
    const { error: upErr } = await (supabase.storage.from("registration-media") as any).uploadToSignedUrl(slot.path, slot.token, blob, { contentType: "image/jpeg" });
    if (upErr) return { ok: false, errorKey: "dashboard.toastFailed" };

    const confirmRes = await fetch("/api/profile/photos", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ path: slot.path }),
    });
    const confirmed = await confirmRes.json();
    if (!confirmRes.ok) return { ok: false, error: confirmed.error, errorKey: "dashboard.toastFailed" };
    return { ok: true };
  } catch {
    return { ok: false, errorKey: "dashboard.toastFailed" };
  }
}
