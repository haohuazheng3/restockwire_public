import { DeviceList, type DeviceView } from "@/components/account/DeviceList";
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
    <section id="pokemon-notifications" aria-labelledby="pokemon-delivery" className="pane scroll-mt-28 px-4 pt-4 pb-2 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="pokemon-delivery" className="text-xl font-semibold tracking-tight">
          Notifications
        </h2>
      </div>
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
    </section>
  );
}
