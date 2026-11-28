type ReplyBlock = { kind: 'paragraph' | 'heading' | 'ordered' | 'unordered'; lines: string[]; start?: number };

// Render the formatting used in tutor replies as React text, including any HTML-like input.
export function AssistantReply({ text }: { text: string }) {
  const blocks: ReplyBlock[] = [];
  let current: ReplyBlock | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { current = undefined; continue; }
    const bullet = /^[-*+]\s+(.+)$/.exec(line);
    const number = /^(\d{1,3})[.)]\s+(.+)$/.exec(line);
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const kind = bullet ? 'unordered' : number ? 'ordered' : heading ? 'heading' : 'paragraph';
    if (!current || current.kind !== kind || kind === 'heading') {
      current = { kind, lines: [], start: number ? Number(number[1]) : undefined };
      blocks.push(current);
    }
    current.lines.push(bullet?.[1] ?? number?.[2] ?? heading?.[1] ?? line);
  }

  return <div className="assistant-reply">{blocks.map((block, index) => {
    if (block.kind === 'ordered' || block.kind === 'unordered') {
      const List = block.kind === 'ordered' ? 'ol' : 'ul';
      return <List key={index} start={block.start}>{block.lines.map((line, row) => <li key={row}>{emphasis(line)}</li>)}</List>;
    }
    return <p key={index} className={block.kind === 'heading' ? 'reply-heading' : undefined}>{emphasis(block.lines.join('\n'))}</p>;
  })}</div>;
}

function emphasis(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    return part.startsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong> : <code key={index}>{part.slice(1, -1)}</code>;
  });
}
