import type { Role } from "../api/gen";
import { SelectField } from "./SelectField";

const roles: { id: Role; name: string }[] = [
  { id: "owner", name: "Owner" },
  { id: "editor", name: "Editor" },
  { id: "commenter", name: "Commenter" },
  { id: "viewer", name: "Viewer" },
];

type RoleSelectProps = {
  label: string;
  value: Role;
  onChange: (role: Role) => void;
  isDisabled?: boolean;
  hideLabel?: boolean;
  className?: string;
};

export function RoleSelect(props: RoleSelectProps) {
  return <SelectField items={roles} {...props} />;
}
