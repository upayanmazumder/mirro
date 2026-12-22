import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Member } from "../../api/gen";
import { debounce } from "../../lib/timing";
import { memberSearchQuery } from "./queries";

/** The pause after the last key before the member search runs. */
const SEARCH_DELAY_MS = 150;

/** Searches the board members for the name typed after an @. Pass null to stop and clear the list. */
export function useMentionSearch(boardId: string) {
  const [search, setSearch] = useState<string | null>(null);
  const [searchSoon] = useState(() => debounce(SEARCH_DELAY_MS, setSearch));
  useEffect(() => () => searchSoon.cancel(), [searchSoon]);
  const results = useQuery({
    ...memberSearchQuery(boardId, search ?? ""),
    enabled: search !== null,
    placeholderData: keepPreviousData,
  });
  return {
    /** True from the first search until it is stopped, so the list shows only while the user types a name. */
    isActive: search !== null,
    members: search === null ? [] : (results.data?.items ?? []),
    isFetching: results.isFetching,
    /** Runs the search after a pause. Null closes the list at once. */
    search: (query: string | null) => {
      if (query === null) {
        searchSoon.cancel();
        setSearch(null);
      } else searchSoon(query);
    },
  };
}

export const optionId = (listId: string, index: number) =>
  `${listId}-option-${index}`;

interface MentionListProps {
  id: string;
  members: Member[];
  active: number;
  isFetching: boolean;
  onPick: (member: Member) => void;
}

/**
 * The suggestions under a comment field. Focus stays in the field, which names the active option
 * with aria-activedescendant, so the arrow keys and Enter work while the user types.
 */
export function MentionList({
  id,
  members,
  active,
  isFetching,
  onPick,
}: MentionListProps) {
  if (members.length === 0)
    return (
      <p role="status" className="text-muted text-sm">
        {isFetching ? "Searching." : "No member has this name."}
      </p>
    );
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Board members"
      className="rounded-card border-line bg-raised max-h-48 overflow-auto border p-1"
    >
      {members.map((member, index) => (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The field keeps focus, so the keys work there and the options are not tab stops.
        <li
          key={member.user.id}
          id={optionId(id, index)}
          role="option"
          aria-selected={index === active}
          // A press on an option must not take focus from the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(member)}
          className="rounded-control aria-selected:bg-accent-soft cursor-default p-2"
        >
          {member.user.name}
        </li>
      ))}
    </ul>
  );
}
