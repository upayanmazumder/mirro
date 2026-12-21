import type { User } from "../api/gen";

/** Only https avatars render, so a stored URL cannot load script or mixed content. */
function safeAvatar(url: string | null): string | null {
  return url?.startsWith("https://") ? url : null;
}

export function Avatar({ user }: { user: Pick<User, "name" | "avatar_url"> }) {
  const src = safeAvatar(user.avatar_url);
  return src ? (
    <img src={src} alt={user.name} className="size-8 rounded-full" />
  ) : (
    <span
      role="img"
      aria-label={user.name}
      className="bg-accent text-on-accent grid size-8 place-items-center rounded-full font-bold"
    >
      {user.name.charAt(0).toUpperCase()}
    </span>
  );
}
