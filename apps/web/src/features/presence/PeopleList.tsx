import { MenuTrigger, ToggleButton } from "react-aria-components";
import type { Awareness } from "y-protocols/awareness";
import type { User } from "../../api/gen";
import { popIn } from "../../lib/motion";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Menu, MenuItem } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { usePeers } from "./hooks";
import { colorFor, type Peer, type PresenceUser } from "./state";

const MAX_SHOWN = 5;

/** A surface gap, then the person's cursor color, so each avatar matches that person's cursor. */
const ringStyle = (color: string) => ({
  boxShadow: `0 0 0 2px var(--color-surface), 0 0 0 4px ${color}`,
});

type Person = { user: PresenceUser; clients: Peer[] };

/** Who this user follows, and how to start or stop. The canvas owns the state. */
export type FollowControl = {
  following: number | null;
  onFollow: (clientId: number | null) => void;
};

/**
 * A person can have the board open in several tabs. Following picks a tab that sends its view.
 * Older clients send none, so a person with only those cannot be followed.
 */
function leadClient(person: Person): number | undefined {
  return person.clients.find((peer) => peer.view !== undefined)?.clientId;
}

function PersonAvatar({ user }: { user: PresenceUser }) {
  return (
    <li
      ref={popIn}
      title={user.name}
      className="rounded-full"
      style={ringStyle(user.color)}
    >
      <Avatar user={user} size={32} color={user.color} />
    </li>
  );
}

const countClass =
  "bg-paper text-ink border-line grid size-8 place-items-center rounded-full border text-xs font-bold pointer-coarse:size-11";

/** The people past the shown avatars, in a menu so each can still be followed. */
function MorePeople({
  people,
  follow,
}: {
  people: Person[];
  follow: FollowControl;
}) {
  const label = `${people.length} more people`;
  return (
    <MenuTrigger>
      <Button aria-label={label} className={`${countClass} min-h-0 px-0`}>
        +{people.length}
      </Button>
      <Popover className="min-w-44">
        <Menu
          aria-label={label}
          onAction={(key) => {
            const person = people.find((entry) => entry.user.id === key);
            if (person !== undefined)
              follow.onFollow(leadClient(person) ?? null);
          }}
        >
          {people.map((person) => (
            <MenuItem
              key={person.user.id}
              id={person.user.id}
              isDisabled={leadClient(person) === undefined}
            >
              <Avatar user={person.user} size={24} color={person.user.color} />
              Follow {person.user.name}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

function FollowButton({
  person,
  follow,
}: {
  person: Person;
  follow: FollowControl;
}) {
  const { user } = person;
  const isFollowed = person.clients.some(
    (peer) => peer.clientId === follow.following,
  );
  const label = `Follow ${user.name}`;
  return (
    <Tooltip label={isFollowed ? "Stop following" : label} placement="bottom">
      <ToggleButton
        aria-label={label}
        isSelected={isFollowed}
        onChange={(selected) =>
          follow.onFollow(selected ? (leadClient(person) ?? null) : null)
        }
        // The avatar stays 32 px. On touch screens an invisible ring around it makes the target 44 px.
        className="pressed:scale-[.96] relative block rounded-full transition-transform duration-(--dur-fast) pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
        style={({ isSelected }) =>
          isSelected
            ? {
                boxShadow: `0 0 0 2px var(--color-surface), 0 0 0 4px ${user.color}, 0 0 0 6px var(--color-surface), 0 0 0 7px ${user.color}`,
              }
            : ringStyle(user.color)
        }
      >
        <Avatar user={user} size={32} color={user.color} />
      </ToggleButton>
    </Tooltip>
  );
}

/**
 * Lists this user and each peer once, even when a peer has the board open in more than one tab.
 * With `follow`, each peer's avatar is a button that follows that person's view.
 */
export function PeopleList({
  awareness,
  self,
  follow,
}: {
  awareness: Awareness;
  self: User;
  follow?: FollowControl;
}) {
  const peers = usePeers(awareness);
  const people = new Map<string, Person>();
  for (const peer of peers) {
    if (peer.user.id === self.id) continue;
    const person = people.get(peer.user.id);
    if (person === undefined)
      people.set(peer.user.id, { user: peer.user, clients: [peer] });
    else person.clients.push(peer);
  }
  const others = [...people.values()];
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
      {others.slice(0, MAX_SHOWN).map((person) =>
        follow === undefined || leadClient(person) === undefined ? (
          <PersonAvatar key={person.user.id} user={person.user} />
        ) : (
          <li key={person.user.id} ref={popIn}>
            <FollowButton person={person} follow={follow} />
          </li>
        ),
      )}
      {hidden > 0 ? (
        <li>
          {follow === undefined ? (
            <span
              role="img"
              aria-label={`${hidden} more people`}
              className={countClass}
            >
              +{hidden}
            </span>
          ) : (
            <MorePeople people={others.slice(MAX_SHOWN)} follow={follow} />
          )}
        </li>
      ) : null}
    </ul>
  );
}
