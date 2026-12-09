export default function Prose({ text = "" }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="mt-6 space-y-4 leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*(\d+\.|[-*])\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0]);
          const Tag = ordered ? "ol" : "ul";
          return (
            <Tag key={i} className={`space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>
              {lines.map((l, j) => <li key={j}>{l.replace(/^\s*(\d+\.|[-*])\s+/, "")}</li>)}
            </Tag>
          );
        }
        return <p key={i} className="whitespace-pre-line">{b}</p>;
      })}
    </div>
  );
}
