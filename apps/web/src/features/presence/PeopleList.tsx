import type { Awareness } from "y-protocols/awareness";
import type { User } from "../../api/gen";
import { Avatar } from "../../ui/Avatar";
import { usePeers } from "./hooks";
import { colorFor } from "./state";

const MAX_SHOWN = 5;

/** A surface gap, then the person's cursor color, so each avatar matches that person's cursor. */
const ringStyle = (color: string) => ({
  boxShadow: `0 0 0 2px var(--color-surface), 0 0 0 4px ${color}`,
});

/** Lists this user and each peer once, even when a peer has the board open in more than one tab. */
export function PeopleList({
  awareness,
  self,
}: {
  awareness: Awareness;
  self: User;
}) {
  const peers = usePeers(awareness);
  const others = [
    ...new Map(
      peers
        .filter((peer) => peer.user.id !== self.id)
        .map((peer) => [peer.user.id, peer.user]),
    ).values(),
  ];
  const hidden = others.length - MAX_SHOWN;
  return (
    <ul
      aria-label="People on this board"
      className="flex items-center gap-1.5 px-1"
    >
      <li
        title={`${self.name} (you)`}
        className="rounded-full"
        style={ringStyle(colorFor(self.id))}
      >
        <Avatar user={self} size={32} color={colorFor(self.id)} />
      </li>
      {others.slice(0, MAX_SHOWN).map((person) => (
        <li
          key={person.id}
          title={person.name}
          className="rounded-full"
          style={ringStyle(person.color)}
        >
          <Avatar user={person} size={32} color={person.color} />
        </li>
      ))}
      {hidden > 0 ? (
        <li>
          <span
            role="img"
            aria-label={`${hidden} more people`}
            className="bg-paper text-ink border-line grid size-8 place-items-center rounded-full border text-xs font-bold"
          >
            +{hidden}
          </span>
        </li>
      ) : null}
    </ul>
  );
}
