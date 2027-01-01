import { infoPages, infoContent, infoMetadata, type InfoProps } from "../../PublicInfo";

export const dynamic = "force-static";
export const dynamicParams = false;
export const revalidate = 30;
export const generateStaticParams = () => infoPages("pricing");
export const generateMetadata = (props: InfoProps) => infoMetadata("pricing", props);
export default function Page(props: InfoProps) {
  return infoContent("pricing", props);
}
