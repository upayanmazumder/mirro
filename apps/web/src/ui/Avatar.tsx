import type { User } from "../api/gen";

type Size = 24 | 32 | 40;

const sizes: Record<Size, string> = {
  24: "size-6 text-xs",
  32: "size-8 text-sm",
  40: "size-10 text-base",
};

type AvatarProps = {
  user: Pick<User, "name"> & { avatar_url?: string | null };
  size?: Size;
  /** A 2 px ring around the avatar, such as a person's cursor color. */
  ring?: string;
  /** The background behind the initial. Cursor colors keep white text readable. */
  color?: string;
};

/** Only https avatars render, so a stored URL cannot load script or mixed content. */
function safeAvatar(url: string | null | undefined): string | null {
  return url?.startsWith("https://") ? url : null;
}

export function Avatar({ user, size = 32, ring, color }: AvatarProps) {
  const src = safeAvatar(user.avatar_url);
  const style = {
    boxShadow: ring === undefined ? undefined : `0 0 0 2px ${ring}`,
    backgroundColor: src === null ? color : undefined,
  };
  const shape = `${sizes[size]} shrink-0 rounded-full`;
  return src ? (
    <img src={src} alt={user.name} className={shape} style={style} />
  ) : (
    <span
      role="img"
      aria-label={user.name}
      className={`${shape} grid place-items-center font-bold ${color === undefined ? "bg-accent text-on-accent" : "text-white"}`}
      style={style}
    >
      {user.name.charAt(0).toUpperCase()}
    </span>
  );
}
