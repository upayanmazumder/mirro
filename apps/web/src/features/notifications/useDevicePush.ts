import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import { showToast } from "../../ui/Toasts";
import {
  disableDevicePush,
  enableDevicePush,
  readDevicePush,
} from "./devicePush";

/** One cache entry holds the push state, so the switch on the Notifications page and the offer stay in step. */
export const devicePushQuery = queryOptions({
  queryKey: ["devicePush"],
  queryFn: () => readDevicePush(),
  staleTime: Infinity,
  retry: false,
});

/** Turns push on or off for this device and keeps the shared state current. A failure shows a toast. */
export function useSetDevicePush() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) =>
      on ? enableDevicePush() : disableDevicePush(),
    onSuccess: (next) =>
      queryClient.setQueryData(devicePushQuery.queryKey, next),
    onError: (error) => {
      showToast({ title: toUserMessage(error), tone: "danger" });
      void queryClient.invalidateQueries({
        queryKey: devicePushQuery.queryKey,
      });
    },
  });
}
