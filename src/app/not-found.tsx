import { PendingLink as Link } from "@/components/ui/PendingLink";
export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-24 text-center">
      <div className="eyebrow">404</div>
      <h1 className="display mt-2 text-3xl sm:text-5xl">Page not found</h1>
      <div className="mt-6 flex justify-center gap-3">
        <Link href="/" className="btn btn-primary">Pokémon Live</Link>
        <Link href="/account?from=home" className="btn btn-ghost">My alerts</Link>
      </div>
    </div>
  );
}
