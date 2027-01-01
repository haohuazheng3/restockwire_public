import { PendingLink as Link } from "@/components/ui/PendingLink";
import { help } from "@/lib/pokemon/pages";
import { dispatchTiming } from "@/lib/pokemon/guides";

export function AlertPreview() {
  return (
    <section className="grid items-center gap-5 rounded-3xl bg-linear-to-br from-[#132849] via-[#193974] to-[#215697] p-5 text-white sm:p-7 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-2">
        <h2 className="text-2xl font-semibold tracking-tight">Phone Push</h2>
        <p className="max-w-xl text-[15px] leading-6 text-blue-50">
          {dispatchTiming}
        </p>
        <div className="flex items-center gap-4 pt-1">
          <Link href={help + "/notifications"} className="text-sm font-semibold text-white underline underline-offset-4">
            Notification help
          </Link>
        </div>
      </div>
      <div data-nosnippet="" className="space-y-2">
        <p className="text-center text-xs font-medium tracking-wide text-blue-100">Example notification</p>
        <div className="flex items-center gap-3 rounded-[1.25rem] border border-white/70 bg-white/95 p-4 text-sm leading-5 text-slate-950 shadow-lg">
          <span className="block size-10 shrink-0 rounded-xl bg-cover" style={{backgroundImage: "url(/icons/icon-192.png?v=20261224)"}} aria-hidden="true" />
          <div>
            <p className="text-xs text-slate-600">RestockWire · Pokémon</p>
            <p className="font-bold">Prismatic Evolutions Elite Trainer Box</p>
            <p>Target · $49.99 · Available online</p>
          </div>
        </div>
      </div>
    </section>
  );
}
