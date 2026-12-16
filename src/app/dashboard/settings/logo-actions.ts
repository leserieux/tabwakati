"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { diffFields, logAdminAction } from "@/core/audit";

const PATH = "/dashboard/settings";
const BUCKET = "wakiDB";
const MAX_BYTES = 512 * 1024; // sous la limite de 1 Mo des actions serveur Next.js

/** Type réel d'après les premiers octets (le type annoncé par le navigateur n'est pas fiable). SVG refusé : il peut contenir du script. */
function sniff(b: Buffer): { ext: string; mime: string } | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

function fail(msg: string): never {
  redirect(`${PATH}?error=${encodeURIComponent("Logo")}&msg=${encodeURIComponent(msg)}`);
}

export async function updateAssetLogo(formData: FormData) {
  assertCanWrite();
  const symbol = String(formData.get("symbol") ?? "");
  const link = String(formData.get("icon_url") ?? "").trim();
  const file = formData.get("icon_file");
  const hasFile = file instanceof File && file.size > 0;

  if (hasFile && link) fail("Choisis un lien ou une image, pas les deux.");
  if (!hasFile && !link) fail("Ajoute un lien ou choisis une image.");

  const db = getSupabaseAdmin();
  const { data: before, error: readError } = await db.from("supported_assets").select("icon_url").eq("symbol", symbol).maybeSingle();
  if (readError || !before) fail(`Actif ${symbol} introuvable.`);

  let url = link;
  if (hasFile) {
    if (file.size > MAX_BYTES) fail("Image trop lourde : 512 Ko maximum.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = sniff(bytes);
    if (!type) fail("Format refusé : PNG, JPG ou WEBP uniquement.");
    // Nom daté : l'application ne garde pas l'ancien logo en cache.
    const path = `asset-logos/${symbol.toLowerCase().replace(/[^a-z0-9-]/g, "")}-${Date.now()}.${type.ext}`;
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: type.mime });
    if (error) fail(`Envoi de l'image impossible : ${error.message}`);
    url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  } else if (!/^https:\/\/[^\s]+$/i.test(link)) {
    fail("Le lien doit commencer par https://");
  }

  const patch = { icon_url: url };
  const { error } = await db.from("supported_assets").update(patch).eq("symbol", symbol);
  await logAdminAction({
    action: "asset.logo.update",
    summary: `Logo ${symbol}`,
    target: `supported_assets#${symbol}`,
    changes: diffFields(before, patch),
    status: error ? "error" : "success",
    errorMessage: error?.message
  });
  if (error) fail(error.message);

  revalidatePath(PATH);
  redirect(`${PATH}?saved=${encodeURIComponent(`Logo ${symbol}`)}`);
}

function failDecimals(msg: string): never {
  redirect(`${PATH}?error=${encodeURIComponent("Décimales")}&msg=${encodeURIComponent(msg)}`);
}

/** Les décimales ne se corrigent que tant qu'aucun client n'a détenu, déposé ou retiré l'actif. */
export async function updateAssetDecimals(formData: FormData) {
  assertCanWrite();
  const symbol = String(formData.get("symbol") ?? "");
  const raw = String(formData.get("decimals") ?? "").trim();
  const decimals = Number(raw);
  if (raw === "" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) failDecimals("Un nombre entier de 0 à 18 est attendu.");

  const db = getSupabaseAdmin();
  const { data: before, error: readError } = await db.from("supported_assets").select("decimals").eq("symbol", symbol).maybeSingle();
  if (readError || !before) failDecimals(`Actif ${symbol} introuvable.`);

  const { count, error: countError } = await db
    .from("user_balances")
    .select("id", { count: "exact", head: true })
    .eq("asset_symbol", symbol)
    .or("available_balance.neq.0,staking_balance.neq.0,pending_balance.neq.0,total_deposited.neq.0,total_withdrawn.neq.0");
  if (countError || count === null) failDecimals("Impossible de vérifier les soldes : rien n'a été modifié.");
  if (count > 0) failDecimals(`${symbol} est déjà utilisé par ${count} client(s) : décimales verrouillées.`);

  const patch = { decimals };
  const { error } = await db.from("supported_assets").update(patch).eq("symbol", symbol);
  await logAdminAction({
    action: "asset.decimals.update",
    summary: `Décimales ${symbol}`,
    target: `supported_assets#${symbol}`,
    changes: diffFields(before, patch),
    status: error ? "error" : "success",
    errorMessage: error?.message
  });
  if (error) failDecimals(error.message);

  revalidatePath(PATH);
  redirect(`${PATH}?saved=${encodeURIComponent(`Décimales ${symbol}`)}`);
}
