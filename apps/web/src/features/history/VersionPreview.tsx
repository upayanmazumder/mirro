import type { BoardObject } from "@mirro/board-model";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "../../ui/Skeleton";
import { BoardThumbnail } from "../canvas/BoardThumbnail";
import { versionObjectsQuery } from "./versionObjects";

const PAPER =
  "rounded-control border-line bg-paper relative grid shrink-0 place-items-center overflow-hidden border bg-[radial-gradient(var(--color-dot)_1px,transparent_1.2px)] bg-size-[10px_10px]";

type PreviewFrameProps = {
  /** The objects to draw. Undefined while they load. */
  objects: readonly BoardObject[] | undefined;
  width: number;
  height: number;
  /** Lets the picture shrink with the dialog on small screens. */
  fluid?: boolean;
  /** The objects did not load. Large previews say so. */
  failed?: boolean;
};

/** A dotted paper box with a picture of the objects, or a placeholder while they load. */
export function PreviewFrame({
  objects,
  width,
  height,
  fluid = false,
  failed = false,
}: PreviewFrameProps) {
  return (
    <div
      className={`${PAPER} ${fluid ? "aspect-[16/10] w-full [&_canvas]:h-auto! [&_canvas]:w-full!" : ""}`}
      style={fluid ? { maxWidth: width } : { width, height }}
    >
      {failed ? (
        fluid ? (
          <p className="text-muted px-4 text-center text-sm">
            The preview did not load.
          </p>
        ) : null
      ) : objects === undefined ? (
        <Skeleton className="absolute inset-0" />
      ) : (
        <BoardThumbnail objects={objects} width={width} height={height} />
      )}
    </div>
  );
}

type VersionPreviewProps = {
  boardId: string;
  versionId: string;
  width: number;
  height: number;
  fluid?: boolean;
  /** Loads only once the box scrolls into view, so a long list does not fetch every version. */
  lazy?: boolean;
};

/** A picture of a saved version. Loading it never changes the live board. */
export function VersionPreview({
  boardId,
  versionId,
  lazy = false,
  ...frame
}: VersionPreviewProps) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!lazy);
  const query = useQuery({
    ...versionObjectsQuery(boardId, versionId),
    enabled: seen,
  });

  useEffect(() => {
    const element = box.current;
    if (seen || element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: "120px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);

  return (
    <div ref={box} className={frame.fluid ? "w-full" : "shrink-0"}>
      <PreviewFrame objects={query.data} failed={query.isError} {...frame} />
    </div>
  );
}
