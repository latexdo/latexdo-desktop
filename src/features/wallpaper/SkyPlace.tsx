import { MapPin, Sunrise, Sunset } from "lucide-react";
import { useMemo } from "react";
import { chosenZone, clockAt, computerPlace, placeOf, places, sunTimes } from "./sky";

/** Whose sky it is: found from the clock, and changed here when it is wrong. */
export function SkyPlace() {
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
  const own = useMemo(() => computerPlace(), []);
  const { rise, set } = useMemo(() => sunTimes(Date.now(), place), [place]);
  return (
    <div className="sky-place">
      <label>
        <MapPin size={15} aria-hidden="true" />
        <select
          aria-label="City of your sky"
          value={zone}
          onChange={(event) => chosenZone.set(event.target.value)}
        >
          <option value="">{own.city || "My time zone"}</option>
          {places
            .filter((each) => each.zone !== own.zone)
            .map((each) => (
              <option key={each.zone} value={each.zone}>
                {each.city}
              </option>
            ))}
        </select>
      </label>
      {rise ? (
        <span title="Sunrise">
          <Sunrise size={15} aria-hidden="true" />
          <span className="sr-only">Sunrise</span> {clockAt(rise, place)}
        </span>
      ) : null}
      {set ? (
        <span title="Sunset">
          <Sunset size={15} aria-hidden="true" />
          <span className="sr-only">Sunset</span> {clockAt(set, place)}
        </span>
      ) : null}
    </div>
  );
}
