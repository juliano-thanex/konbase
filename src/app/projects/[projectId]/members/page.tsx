import { redirect } from "next/navigation";

/** People moved to the Team screen under the profile button. */
export default function MembersPage() {
  redirect("/team");
}
