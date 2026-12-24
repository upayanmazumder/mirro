import { useQuery } from "@tanstack/react-query";
import { Switch } from "../../ui/Switch";
import { type DevicePushState } from "./devicePush";
import { devicePushQuery, useSetDevicePush } from "./useDevicePush";

const DESCRIPTIONS: Record<DevicePushState, string> = {
  unsupported:
    "This browser cannot show Mirro notifications. On iPhone and iPad, install Mirro first.",
  unavailable: "Notifications on devices are off for this Mirro server.",
  blocked:
    "Notifications are blocked for Mirro. Allow them in your browser settings, then try again.",
  on: "Mentions and replies show on this device, even when Mirro is closed.",
  off: "Turn this on to see mentions and replies on this device when Mirro is closed.",
};

export function DevicePushCard() {
  const state = useQuery(devicePushQuery);
  const toggle = useSetDevicePush();
  const current = state.data;
  const usable = current === "on" || current === "off";
  return (
    <section
      aria-labelledby="device-push-title"
      className="border-line rounded-control flex flex-col gap-2 border p-4"
    >
      <h2 id="device-push-title" className="font-bold">
        Notifications on this device
      </h2>
      <p className="text-muted text-sm">
        {current === undefined
          ? state.isError
            ? "Mirro could not check notifications on this device."
            : "Checking this device…"
          : DESCRIPTIONS[current]}
      </p>
      <Switch
        label="Show notifications on this device"
        isSelected={current === "on"}
        isDisabled={!usable || toggle.isPending}
        onChange={(on) => toggle.mutate(on)}
      />
    </section>
  );
}
