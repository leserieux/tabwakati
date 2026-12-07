import { redirect } from "next/navigation";

/** Ancienne adresse du staking : la page est maintenant dans Produits › Staking (/dashboard/staking). */
export default function OldStakingRedirect() {
  redirect("/dashboard/staking");
}
