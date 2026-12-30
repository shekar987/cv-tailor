// Serve the same tab before hydration and when JavaScript is disabled.
import SponsorList, { listProps } from "../SponsorList";
export { metadata } from "../page";
export const dynamicParams = false;
export const revalidate = 10800;
export function generateStaticParams() {
  return ["software","data","business","internships"].map(kind => ({kind}));
}

export default async function KindPage({params}: {params:Promise<{kind:string}>}) {
  return <SponsorList {...await listProps()} kind={(await params).kind} />;
}
