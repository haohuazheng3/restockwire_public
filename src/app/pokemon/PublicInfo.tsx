import { paths } from "@/lib/pokemon/pages";
import PublicPage, { generateMetadata as metadata } from "./[[...parts]]/page";

// The plan and help pages have a public, historical price directory only.
// The stock pages, setup/sign-in state and account pages never enter ISR.
type Section = "help" | "pricing";
export type InfoProps = { params: Promise<{ info?: string[] }> };

export function infoPages(section: Section) {
  const base = "/pokemon/" + section;
  return paths.filter(p => p === base || p.startsWith(base + "/"))
    .map(p => ({ info: p.split("/").slice(3) }));
}
function parts(section: Section, props: InfoProps) {
  return props.params.then(({ info = [] }) => ({ parts: [section, ...info] }));
}
export function infoMetadata(section: Section, props: InfoProps) {
  return metadata({ params: parts(section, props) });
}
export function infoContent(section: Section, props: InfoProps) {
  return PublicPage({ params: parts(section, props) });
}
