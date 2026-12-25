import { UserRound } from "lucide-react";
import type { ResearcherProfile } from "../features/ai/researcherProfile";

const figures = { male: "👨‍🔬", female: "👩‍🔬", undisclosed: "🧑‍🔬" } as const;

function initials(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

/** The person's own picture, else a figure they chose, else their initials. */
export function ProfileAvatar({
  profile,
}: {
  profile: Pick<ResearcherProfile, "picture" | "gender" | "displayName">;
}) {
  return (
    <span
      className="account-avatar"
      data-look={profile.picture ? "picture" : profile.gender || "plain"}
      aria-hidden="true"
    >
      {profile.picture ? (
        <img src={profile.picture} alt="" />
      ) : profile.gender ? (
        figures[profile.gender]
      ) : (
        initials(profile.displayName) || <UserRound strokeWidth={1.6} />
      )}
    </span>
  );
}
