import type { Awareness } from "y-protocols/awareness";
import type { User } from "../../api/gen";
import { Avatar } from "../../ui/Avatar";
import { usePeers } from "./hooks";

const MAX_SHOWN = 5;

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
    <ul aria-label="People on this board" className="flex -space-x-2">
      <li>
        <Avatar user={self} ring="var(--color-surface)" />
      </li>
      {others.slice(0, MAX_SHOWN).map((person) => (
        <li key={person.id}>
          <Avatar
            user={person}
            color={person.color}
            ring="var(--color-surface)"
          />
        </li>
      ))}
      {hidden > 0 ? (
        <li>
          <span
            role="img"
            aria-label={`${hidden} more people`}
            className="bg-sand ring-surface text-ink grid size-8 place-items-center rounded-full text-xs font-bold ring-2"
          >
            +{hidden}
          </span>
        </li>
      ) : null}
    </ul>
  );
}
