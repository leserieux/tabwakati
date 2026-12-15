import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// L'ancienne page « Activité » dupliquait la Vue d'ensemble : son contenu y a été fusionné.
export default function ActivityRedirect() {
  redirect("/dashboard");
}
