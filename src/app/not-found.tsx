import { NotFoundLinks } from "@/components/site/NotFoundLinks";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-24 text-center">
      <div className="eyebrow">404</div>
      <h1 className="display mt-2 text-3xl sm:text-5xl">Page not found</h1>
      <NotFoundLinks />
    </div>
  );
}
