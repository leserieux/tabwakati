"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { getCurrentActor, logAdminAction } from "@/core/audit";

const PATH = "/dashboard/liquidity";

function fail(asset: string, msg: string): never {
  redirect(`${PATH}?error=${encodeURIComponent(asset || "réserve")}&msg=${encodeURIComponent(msg)}`);
}

export async function adjustLiquidity(formData: FormData) {
  assertCanWrite();
  const asset = String(formData.get("asset_symbol") || "").trim();
  const direction = String(formData.get("direction") || "").trim();
  const amount = Number(formData.get("amount"));
  const reason = String(formData.get("reason") || "").trim();

  if (!asset) fail(asset, "Choisis un actif.");
  if (direction !== "add" && direction !== "remove") fail(asset, "Sens invalide.");
  if (!Number.isFinite(amount) || amount <= 0) fail(asset, "Le montant doit être un nombre supérieur à 0.");
  if (reason.length < 5) fail(asset, "Indique un motif (5 caractères minimum) : c'est ce qui rendra ce mouvement compréhensible dans 6 mois.");

  const { data, error } = await getSupabaseAdmin().rpc("fn_admin_adjust_liquidity", {
    p_asset_symbol: asset,
    p_direction: direction,
    p_amount: amount,
    p_reason: reason,
    p_actor: getCurrentActor()
  });
  const res = (data ?? null) as { success?: boolean; error?: string } | null;
  const failure = error?.message || (!res || res.success !== true ? res?.error || "Réponse inattendue de la base." : null);

  // En cas de succès, le journal d'audit est écrit par la fonction SQL, dans la même transaction que l'effet.
  if (failure) {
    await logAdminAction({
      action: direction === "add" ? "liquidity.topup" : "liquidity.withdraw",
      summary: `Réserve ${asset}`,
      target: `treasury_wallets#${asset}`,
      status: "error",
      errorMessage: failure
    });
  }

  revalidatePath(PATH);
  if (failure) fail(asset, failure);
  redirect(`${PATH}?saved=${encodeURIComponent(asset)}`);
}
