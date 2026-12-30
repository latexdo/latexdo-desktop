import { useEscape } from "../../../useEscape";
import { X } from "lucide-react";
import { associationSocialLinks } from "../../settings/associationSocialLinks";
import { followInvite } from "./followInvite";
import "./featureTips.css";

const [linkedIn, ...otherNetworks] = associationSocialLinks;

export interface FollowInviteCardProps {
  onFollow: (url: string) => void;
  onLater: () => void;
  onNever: () => void;
}

/** The invitation to follow LatexDo, in the place of a feature tip. */
export function FollowInviteCard({
  onFollow,
  onLater,
  onNever,
}: FollowInviteCardProps) {
  useEscape(onLater, { shared: true });
  return (
    <aside
      className="feature-tip"
      role="complementary"
      aria-labelledby="feature-tip-title"
    >
      <button
        type="button"
        className="feature-tip-close"
        onClick={onLater}
        aria-label="Not now"
        title="Not now"
      >
        <X size={14} />
      </button>
      <div className="feature-tip-badge" aria-hidden="true">
        <followInvite.icon size={20} strokeWidth={1.8} />
      </div>
      <div className="feature-tip-text">
        <span className="feature-tip-eyebrow">Enjoying LatexDo?</span>
        <h3 id="feature-tip-title">{followInvite.title}</h3>
        <p>{followInvite.body}</p>
        <div className="feature-tip-actions">
          <button
            type="button"
            className="feature-tip-primary"
            onClick={() => onFollow(linkedIn.url)}
          >
            Follow on LinkedIn
          </button>
          <span className="feature-tip-networks">
            {otherNetworks.map(({ name, url, path }) => (
              <button
                key={name}
                type="button"
                aria-label={`Follow on ${name}`}
                title={`Follow on ${name}`}
                onClick={() => onFollow(url)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                  <path d={path} fill="currentColor" fillRule="evenodd" />
                </svg>
              </button>
            ))}
          </span>
          <button type="button" className="feature-tip-off" onClick={onNever}>
            Don’t ask again
          </button>
        </div>
      </div>
    </aside>
  );
}
