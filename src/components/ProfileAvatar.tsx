import { UserRound } from "lucide-react";
import type { ResearcherProfile } from "../features/ai/researcherProfile";

/** One-color figures: shoulders and a head, with the hair telling them apart. */
const shoulders =
  "M12 15.2c-4.6 0-7.6 2.3-8.2 5.6-.1.6.4 1.2 1 1.2h14.4c.6 0 1.1-.6 1-1.2-.6-3.3-3.6-5.6-8.2-5.6Z";
const figures = {
  male: ["M12 3.4a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6Z"],
  female: [
    "M12 2.4c-3.6 0-5.9 2.5-5.9 6 0 2.2-.5 3.7-1.5 5 1.5.7 3.1.8 4.6.4h5.6c1.5.4 3.1.3 4.6-.4-1-1.3-1.5-2.8-1.5-5 0-3.5-2.3-6-5.9-6Z",
  ],
  undisclosed: ["M12 3.8a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z"],
} as const;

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
        <svg viewBox="0 0 24 24" fill="currentColor">
          {[...figures[profile.gender], shoulders].map((path) => (
            <path key={path} d={path} />
          ))}
        </svg>
      ) : (
        initials(profile.displayName) || <UserRound strokeWidth={1.6} />
      )}
    </span>
  );
}
