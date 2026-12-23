/** The content of one file such as `messages/de-CH.json`. */
export type Messages = Record<string, unknown>;

interface Variants {
  declarations?: string[];
  match?: Record<string, string>;
}

/** Turns nested groups into names such as `form.title`. Lists hold a text with several forms. */
function flatten(messages: Messages, prefix = ''): Map<string, unknown> {
  const result = new Map<string, unknown>();
  for (const [key, value] of Object.entries(messages)) {
    if (key === '$schema') continue;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      for (const entry of flatten(value as Messages, `${prefix}${key}.`)) result.set(...entry);
    } else {
      result.set(prefix + key, value);
    }
  }
  return result;
}

function findMessageProblems(value: unknown, locale: string): string[] {
  const variants = Array.isArray(value) ? (value as Variants[]) : [];
  const forms = variants.flatMap(({ match }) => Object.entries(match ?? {}));
  const texts = Array.isArray(value) ? forms.map(([, text]) => text) : [value];
  const problems: string[] = [];

  if (texts.length === 0 || texts.some((text) => typeof text !== 'string' || !text.trim())) {
    problems.push('is empty');
  }
  if (
    new Intl.Locale(locale).language === 'de' &&
    texts.some((text) => /[ßẞ]/.test(String(text)))
  ) {
    problems.push('contains ß, write ss');
  }
  for (const { declarations = [], match = {} } of variants) {
    for (const declaration of declarations) {
      const name = /^local (\w+) = \w+: plural\b/.exec(declaration)?.[1];
      if (!name) continue;
      const covered = new Set(
        Object.keys(match).flatMap((key) =>
          key
            .split(',')
            .map((condition) => condition.trim().split('='))
            .filter(([selector]) => selector === name)
            .map(([, form]) => form)
        )
      );
      const { pluralCategories } = new Intl.PluralRules(locale).resolvedOptions();
      for (const form of pluralCategories) {
        if (!covered.has(form) && !covered.has('*')) problems.push(`has no form for "${form}"`);
      }
    }
  }
  return problems;
}

/** Finds texts that are missing in a language, are empty or contain ß in German. */
export function findProblems(files: Record<string, Messages>): string[] {
  const all = Object.entries(files).map(([locale, file]) => ({ locale, texts: flatten(file) }));
  const keys = new Set(all.flatMap(({ texts }) => [...texts.keys()]));
  return all.flatMap(({ locale, texts }) =>
    [...keys].flatMap((key) =>
      (texts.has(key) ? findMessageProblems(texts.get(key), locale) : ['is missing']).map(
        (problem) => `${locale}: ${key} ${problem}`
      )
    )
  );
}
