import { STORE_URL } from "@/lib/agent/oneClick";

export function ExtensionInstall({children, url=STORE_URL}:{children:React.ReactNode;url?:string}) {
  if (!url) return <>{children}</>;
  return <a className="ad-main ad-get" href={url} target="_blank" rel="noopener noreferrer">Add to Chrome</a>;
}
