import { infoPages, infoContent, infoMetadata, type InfoProps } from "../../PublicInfo";

export const dynamic = "force-static";
export const dynamicParams = false;
export const revalidate = 30;
export const generateStaticParams = () => infoPages("help");
export const generateMetadata = (props: InfoProps) => infoMetadata("help", props);
export default function Page(props: InfoProps) {
  return infoContent("help", props);
}
