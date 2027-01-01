import { DeviceList, type DeviceView } from "@/components/account/DeviceList";
import { Pill } from "@/components/account/DashKit";
import { BellIcon } from "@/components/account/icons";
import { Section } from "@/components/alerts/Section";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { env } from "@/lib/env";
import type { DeviceSummary } from "@/lib/devices";
import { PokemonChannels } from "./PokemonChannels";

export function PokemonNotifications({
  email,
  devices,
  installations,
}: {
  email: string;
  devices: DeviceSummary;
  installations: DeviceView[];
}) {
  return (
    <Section id="pokemon-notifications" group={DASHBOARD_GROUP} icon={<BellIcon />} title="Notifications" defaultOpen={false}
      status={
        <>
          <Pill tone="ok">Email on</Pill>
          <Pill tone={devices.active > 0 ? "ok" : "mute"}>{devices.active > 0 ? "Push on" : "Push off"}</Pill>
        </>
      }>
      <PokemonChannels
        email={email}
        devices={devices}
        publicKey={env.vapidPublicKey()}
      />
      {installations.length > 0 && (
        <details className="border-t border-line py-2">
          <summary className="cursor-pointer py-2 text-sm font-medium">Push devices · {installations.length}</summary>
          <DeviceList devices={installations} confirmRemoval="Stop all RestockWire notifications on this installation? Your plan stays active." />
        </details>
      )}
    </Section>
  );
}
