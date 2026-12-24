type Request = { messages: { role: string; content: string }[] };

/** The English a translation request asks for, and the language it asks for. */
export function askedFor(request: Request): { locale: string; content: Record<string, unknown> } {
  const prompt = request.messages[request.messages.length - 1].content;
  const [, rest] = prompt.split('Content to translate:\n');
  const json = rest.slice(0, rest.search(/\n}\n|\n}$/) + 2);
  return { locale: /content into [A-Za-z]+ \((\w+)\)/.exec(prompt)![1], content: JSON.parse(json) };
}

const mark = (value: unknown, locale: string, key = ''): unknown => {
  if (typeof value === 'string') return key === 'url' ? value : `${locale}:${value}`;
  if (Array.isArray(value)) return value.map((item) => mark(item, locale));
  return Object.fromEntries(Object.entries(value as object).map(([name, item]) => [name, mark(item, locale, name)]));
};

/** Answers like the provider would, marking every text with its language. */
export async function echoTranslator(request: Request) {
  const { locale, content } = askedFor(request);
  return { choices: [{ message: { content: JSON.stringify(mark(content, locale)) } }] };
}
