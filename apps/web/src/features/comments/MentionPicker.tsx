import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ComboBox,
  Input,
  Label,
  ListBox,
  ListBoxItem,
} from "react-aria-components";
import type { Member, User } from "../../api/gen";
import { debounce } from "../../lib/timing";
import { Popover } from "../../ui/Popover";
import { inputClass } from "../../ui/TextField";
import { memberSearchQuery } from "./queries";

type MentionPickerProps = {
  boardId: string;
  onPick: (user: User) => void;
};

/** Searches board members as the user types and adds the picked member as a mention. */
export function MentionPicker({ boardId, onPick }: MentionPickerProps) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [setSearchSoon] = useState(() => debounce(200, setSearch));
  useEffect(() => () => setSearchSoon.cancel(), [setSearchSoon]);
  const results = useQuery({
    ...memberSearchQuery(boardId, search),
    enabled: search !== "",
    placeholderData: keepPreviousData,
  });
  const members = search === "" ? [] : (results.data?.items ?? []);

  return (
    <ComboBox
      className="flex flex-col gap-1"
      inputValue={input}
      onInputChange={(value) => {
        setInput(value);
        setSearchSoon(value.trim());
      }}
      value={null}
      onChange={(key) => {
        const member = members.find(({ user }) => user.id === key);
        if (member === undefined) return;
        onPick(member.user);
        setInput("");
        setSearchSoon.cancel();
        setSearch("");
      }}
      items={members}
      allowsEmptyCollection
    >
      <Label className="text-sm font-bold">Mention a board member</Label>
      <Input className={`${inputClass} min-h-11`} />
      <Popover className="w-(--trigger-width)">
        <ListBox<Member>
          className="max-h-60 overflow-auto p-1 outline-none"
          renderEmptyState={() => (
            <p className="p-2 text-sm">
              {results.isFetching ? "Searching." : "No member has this name."}
            </p>
          )}
        >
          {({ user }) => (
            <ListBoxItem
              id={user.id}
              textValue={user.name}
              className="rounded-control focused:bg-line/60 focus-visible:ring-accent cursor-default p-2 outline-none focus-visible:ring-2 focus-visible:ring-inset"
            >
              {user.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}
