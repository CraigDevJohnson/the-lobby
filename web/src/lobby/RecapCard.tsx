import { AdminIcon } from "../AdminIcon";
import type { Choice, Form, Group } from "../recapGroup/group";
import { GroupSettings } from "../recapGroup/GroupSettings";
import type { GroupHeld } from "../recapGroup/useGroup";

// The Foundry recap card on Lobby Admin (#402, ADR 0023): the group that
// reads the "Previously on…" card, who is in it and who writes it.
export function RecapCard({
  recap,
  held,
  stale,
  ...settings
}: {
  recap: GroupHeld<Group>;
  choices: Choice[];
  held: boolean;
  // The Members on screen may be out of date, which holds the card too.
  stale: boolean;
  saving: boolean;
  onSave: (form: Form) => void;
}) {
  return (
    <section ref={recap.refs.card} className="mcx la-recap" aria-labelledby="la-recap-title">
      <h2 ref={recap.refs.title} id="la-recap-title" className="mcx-title" tabIndex={-1}>
        <AdminIcon name="recap" />Foundry recap
      </h2>
      <p className="mcx-lead">One group reads a recap card on the Foundry page. Its writer and Foundry Admins write it there.</p>
      <GroupSettings recap={recap} held={held || stale} {...settings} />
    </section>
  );
}
