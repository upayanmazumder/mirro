import { useCallback, useEffect, useRef } from "react";
import { useStore } from "zustand";
import { prefersReducedMotion } from "../../lib/motion";
import { clampZoom, type Camera } from "./camera";
import { interpolate } from "./motion";
import type { CanvasSession } from "./session";
import type { CanvasStore } from "./store";

/** A leader's view arrives at 10 Hz, so each step glides over that time instead of jumping. */
const FOLLOW_MS = 100;

/** Another person's camera and canvas size in screen pixels, as their presence sends it. */
export type LeaderView = Camera & { w: number; h: number };

/**
 * The camera that shows all of the leader's visible area in a canvas of this size, centered.
 * It can zoom past 100%, because the follower sees what the leader sees.
 */
export function viewCamera(
  view: LeaderView,
  width: number,
  height: number,
): Camera {
  const w = view.w / view.zoom;
  const h = view.h / view.zoom;
  const zoom = clampZoom(Math.min(width / w, height / h));
  return {
    x: view.x + w / 2 - width / (2 * zoom),
    y: view.y + h / 2 - height / (2 * zoom),
    zoom,
  };
}

const gliding = new WeakMap<CanvasStore, () => void>();

/**
 * Moves the camera to the leader's view while the store still follows.
 * The move stops when following ends or when this user moves the camera.
 */
export function followView(
  store: CanvasStore,
  view: LeaderView,
  width: number,
  height: number,
): void {
  gliding.get(store)?.();
  const { camera: from, followCamera } = store.getState();
  const target = viewCamera(view, width, height);
  if (prefersReducedMotion()) {
    followCamera(target);
    return;
  }
  // A new camera object stops a running zoom or fit animation, which would otherwise end following.
  let last = { ...from };
  followCamera(last);
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const state = store.getState();
    if (state.following === null || state.camera !== last) return;
    const t = (now - start) / FOLLOW_MS;
    last = t >= 1 ? target : interpolate(from, target, t);
    followCamera(last);
    if (t < 1) frame = requestAnimationFrame(step);
    else gliding.delete(store);
  });
  gliding.set(store, () => cancelAnimationFrame(frame));
}

/** Fits the leader's view into this canvas at its current size. */
function fitLeader(session: CanvasSession, view: LeaderView): void {
  const element = session.host.current;
  if (element !== null)
    followView(session.store, view, element.clientWidth, element.clientHeight);
}

/** The follow state of one canvas, with the handlers that the people list and the banner need. */
export function useFollow(session: CanvasSession) {
  const { store } = session;
  const following = useStore(store, (state) => state.following);
  const latest = useRef<LeaderView | null>(null);
  const onFollow = useCallback(
    (clientId: number | null) => store.getState().follow(clientId),
    [store],
  );
  const onStop = useCallback(() => store.getState().follow(null), [store]);
  const onView = useCallback(
    (view: LeaderView) => {
      latest.current = view;
      fitLeader(session, view);
    },
    [session],
  );
  // The leader may stand still while this canvas changes size, so the view fits again.
  useEffect(() => {
    const element = session.host.current;
    if (following === null || element === null) return;
    const observer = new ResizeObserver(() => {
      if (latest.current !== null) fitLeader(session, latest.current);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      latest.current = null;
    };
  }, [following, session]);
  return { following, onFollow, onStop, onView };
}
