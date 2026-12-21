import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import type * as Y from "yjs";

/** Frame tags from docs/reference/realtime-protocol.md. Tags 0 and 1 follow y-protocols. */
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
export const MESSAGE_EVENT = 100;

export function syncStep1Frame(doc: Y.Doc): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function updateFrame(update: Uint8Array): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function awarenessFrame(
  awareness: awarenessProtocol.Awareness,
  clients: number[],
): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, clients),
  );
  return encoding.toUint8Array(encoder);
}

export type Incoming =
  | { kind: "sync"; reply: Uint8Array<ArrayBuffer> | null; syncedNow: boolean }
  | { kind: "awareness" }
  | { kind: "event"; json: string }
  | { kind: "unknown" };

/**
 * Applies one server frame to the doc or the awareness.
 * A sync frame can produce a reply, for example sync step 2 for the server's step 1.
 */
export function readFrame(
  data: Uint8Array,
  doc: Y.Doc,
  awareness: awarenessProtocol.Awareness,
  origin: unknown,
): Incoming {
  const decoder = decoding.createDecoder(data);
  const tag = decoding.readVarUint(decoder);
  if (tag === MESSAGE_SYNC) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    const type = syncProtocol.readSyncMessage(decoder, encoder, doc, origin);
    return {
      kind: "sync",
      reply:
        encoding.length(encoder) > 1 ? encoding.toUint8Array(encoder) : null,
      syncedNow: type === syncProtocol.messageYjsSyncStep2,
    };
  }
  if (tag === MESSAGE_AWARENESS) {
    awarenessProtocol.applyAwarenessUpdate(
      awareness,
      decoding.readVarUint8Array(decoder),
      origin,
    );
    return { kind: "awareness" };
  }
  if (tag === MESSAGE_EVENT) {
    return { kind: "event", json: decoding.readVarString(decoder) };
  }
  return { kind: "unknown" };
}

/** Reads a Mirro event frame. Returns null for any other frame. */
export function readEventFrame(data: Uint8Array): string | null {
  const decoder = decoding.createDecoder(data);
  return decoding.readVarUint(decoder) === MESSAGE_EVENT
    ? decoding.readVarString(decoder)
    : null;
}
