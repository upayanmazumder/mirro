import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { toUserMessage } from "../../api/errors";
import { showToast } from "../../ui/Toasts";
import {
  disableDevicePush,
  enableDevicePush,
  readDevicePush,
  type DevicePushState,
} from "./devicePush";

/** One cache entry holds the push state, so the switch on the Notifications page and the offer stay in step. */
export const devicePushQuery = queryOptions({
  queryKey: ["devicePush"],
  queryFn: () => readDevicePush(),
  staleTime: Infinity,
  retry: false,
});

/**
 * Turns push on or off for this device and keeps the shared state current. A failure shows a toast.
 * `set` starts the browser work in the press that calls it and hands the pending result to the mutation.
 * Starting it inside the mutation function would run it later, and Safari accepts the permission request only inside the press.
 */
export function useSetDevicePush() {
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: (pending: Promise<DevicePushState>) => pending,
    // A retry would wait on the same settled result.
    retry: false,
    onSuccess: (next) =>
      queryClient.setQueryData(devicePushQuery.queryKey, next),
    onError: (error) => {
      showToast({ title: toUserMessage(error), tone: "danger" });
      void queryClient.invalidateQueries({
        queryKey: devicePushQuery.queryKey,
      });
    },
  });
  const set = useCallback(
    (on: boolean, onDone?: (state: DevicePushState) => void) =>
      mutate(on ? enableDevicePush() : disableDevicePush(), {
        onSuccess: onDone,
      }),
    [mutate],
  );
  return { set, isPending };
}
