export function Page({ title, lead, children, wide }: { title: string; lead?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto px-4 pt-6 sm:pt-9 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      <h1 className="display text-3xl text-balance sm:text-4xl">{title}</h1>
      {lead && <p className="mt-2 max-w-2xl text-ink-2">{lead}</p>}
      <div className="pane prose-site rw-info mt-5 p-5 sm:p-7">{children}</div>
    </div>
  );
}
