type Props = {
  id: string;
  fileName: string | null;
  snapshot: string | null;
  openPreview?: () => void;
};

export default function SentCvLink({ id, fileName, snapshot, openPreview }: Props) {
  const name = fileName || snapshot;
  if (!name) return null;
  return (
    <p className="cvHelp" style={{ overflowWrap: "anywhere" }}>
      CV sent: {name}{" "}
      <a className="inlineLink"
        href={fileName ? `/api/applications/cv?id=${encodeURIComponent(id)}` : `#cv-${id}`}
        onClick={!fileName && openPreview ? event => { event.preventDefault(); openPreview(); } : undefined}
      >Open</a>
    </p>
  );
}
