import React from "react";
import { Camera } from "lucide-react";
import type { ResearcherProfile } from "../features/ai/researcherProfile";
import { profilePictureFrom } from "../features/ai/profilePicture";
import { ProfileAvatar } from "./ProfileAvatar";
import "./ProfileDialog.css";

/** The person's picture: a click on it chooses another one. */
export function ProfilePicturePicker({
  profile,
  onPick,
  onProblem,
  children,
}: {
  profile: Pick<ResearcherProfile, "picture" | "gender" | "displayName">;
  onPick: (picture: string) => void;
  /** Why the file cannot be used; empty when a new one is tried. */
  onProblem: (problem: string) => void;
  children?: React.ReactNode;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  // Reading a picture takes a moment: what was typed meanwhile must stay, and a
  // page that was left gets nothing any more.
  const latest = React.useRef<typeof onPick | null>(onPick);
  React.useLayoutEffect(() => {
    latest.current = onPick;
    return () => {
      latest.current = null;
    };
  });
  const label = profile.picture ? "Change your picture" : "Add your picture";

  const choose = async (file: File | undefined) => {
    if (!file) return;
    onProblem("");
    try {
      const picture = await profilePictureFrom(file);
      latest.current?.(picture);
    } catch (err) {
      if (!latest.current) return;
      onProblem(err instanceof Error ? err.message : "The picture could not be used.");
    }
  };

  return (
    <>
      <button
        type="button"
        className="account-picture"
        aria-label={label}
        title={`${label}. Only you see it.`}
        onClick={() => input.current?.click()}
      >
        <ProfileAvatar profile={profile} />
        {children}
        <span className="account-picture-badge" aria-hidden="true">
          <Camera size={14} />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Choose a profile picture"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void choose(file);
        }}
      />
    </>
  );
}
