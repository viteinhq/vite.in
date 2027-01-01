// Finds the households that a response probably belongs to. Only the host ever sees the result, and
// nothing follows from it on its own. A wrong household does more harm than none. So typing errors
// are never guessed, and wherever a rule leaves a doubt, the more careful level counts.
//
// Every response has a fixed number of steps to compare its names, whatever they contain. Steps are
// counted, and not time. So the result is the same on every computer, and never depends on other
// responses. Usual lists need far fewer. When the steps do not suffice, there is no suggestion.

/**
 * `certain`: a full name is the same, in exactly one household. `likely`: a part of a name is, or
 * only all names together lead to one household. `several`: more than one household is possible.
 */
export interface Suggestion {
  level: 'certain' | 'likely' | 'several';
  /** Their IDs, in the order of the list. Exactly one, unless the level is `several`. */
  households: string[];
}

interface Word {
  /**
   * The spellings that count as the same word. Two at most: `mueller` and `muller` for «Müller».
   * So it is the same as both of them, and they are not the same as each other.
   */
  keys: string[];
  /** A number for the first and the last of them, which are faster to compare. */
  first: number;
  last: number;
  /** Neither a number nor shortened, as far as one can tell. */
  isWhole: boolean;
  /** May stand for a longer word that begins with it. */
  isBeginning: boolean;
}
interface Name {
  words: Word[];
  /** Has at least two whole words, so it can be the full name of somebody. */
  isFull: boolean;
}

/** Longer names are no names. */
const MAX_WORDS = 12;
/**
 * The same, counted after Unicode has taken the characters apart. Names of 80 characters fit in
 * every script. Only signs that stand for a whole phrase become longer.
 */
const MAX_LENGTH = 320;
/** For all names of a response together. A step compares two words, or looks at a few shelves. */
export const MAX_STEPS = 20_000;
/** To look at a shelf takes a fraction of the time that two words need. */
const SHELVES_PER_STEP = 4;

/** Signs that show nothing, such as the one that only says where a word may break. */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;
/** All that keyboards offer for an apostrophe. It vanishes: «O'Brien» is «OBrien». */
const APOSTROPHE = /['’‘‛`´′＇\u02B9\u02BB\u02BC\u02BD\u05F3]/g;
/** Letters that Unicode does not take apart, with what people write instead. */
const LETTERS: Record<string, string> = {
  ...{ ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o\u0308', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ς: 'σ' }
};
const SPECIAL = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g');
/** Accents of Latin, Greek and Cyrillic letters. In other scripts, such signs are vowels. */
const ACCENT = /[\u0300-\u036F]|[\u1AB0-\u1AFF]|[\u1DC0-\u1DFF]|[\uFE20-\uFE2F]/g;
const UMLAUT = /([aou])\u0308/g;
/** Letters and numbers with their signs. Everything else separates words, also a hyphen. */
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;
/** Scripts in which one sign can be a whole name. */
const SYLLABLES = /^[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Joins two words to one double name. */
const HYPHEN = /^\s*\p{Pd}\s*$/u;

const plain = (text: string) => text.replace(ACCENT, '').normalize('NFC');

function keysOf(word: string): string[] {
  const long = plain(word.replace(UMLAUT, '$1e'));
  const short = plain(word);
  return long === short ? [short] : [long, short];
}

const NO_NAME: Name = { words: [], isFull: false };

/** `numberOf` gives every spelling a number of its own. */
function readName(text: string, numberOf: (key: string) => number): Name {
  const plainText = text.replace(INVISIBLE, '').replace(APOSTROPHE, '').normalize('NFKD');
  if (plainText.length > MAX_LENGTH) return NO_NAME;
  const letters = plainText.toLowerCase().replace(SPECIAL, (letter) => LETTERS[letter] ?? letter);
  const found = [...letters.matchAll(WORD)];
  if (found.length > MAX_WORDS) return NO_NAME;
  /** How many whole words there are. A double name counts once, because it can be a first name. */
  let whole = 0;
  let isCounted = false;
  let end = 0;
  const words = found.map(({ 0: word, index }, at): Word => {
    const isJoined = at > 0 && HYPHEN.test(letters.slice(end, index));
    end = index + word.length;
    const isCut = letters[end] === '.';
    const keys = keysOf(word);
    const hasLetter = LETTER.test(word);
    const isLong = [...(keys[0] ?? '')].length > 1;
    const isWhole = hasLetter && !isCut && (isLong || SYLLABLES.test(word));
    if (!isJoined) isCounted = false;
    if (isWhole && !isCounted) {
      whole++;
      isCounted = true;
    }
    const isLast = at > 0 && at === found.length - 1;
    const isBeginning = hasLetter && !DIGIT.test(word) && (isCut || !isLong || isLast);
    const [first = '', last = first] = keys;
    return { keys, first: numberOf(first), last: numberOf(last), isWhole, isBeginning };
  });
  return { words, isFull: whole > 1 };
}

/** Counts what the names of one response may still cost. */
interface Budget {
  left: number;
}
const isSame = (a: Word, b: Word) =>
  a.first === b.first || a.first === b.last || a.last === b.first || a.last === b.last;
function begins(a: Word, b: Word): boolean {
  if (!a.isBeginning) return false;
  for (const start of a.keys) {
    for (const key of b.keys) if (key.startsWith(start)) return true;
  }
  return false;
}
const lengthOf = ({ keys }: Word) => keys[0]?.length ?? 0;

/**
 * Whether the shorter name can be a part of the longer one. Each of its words is either the same as
 * one there or the beginning of one, and at least one whole word is the same. Means nothing once no
 * steps are left.
 */
function isPart(one: Word[], other: Word[], budget: Budget): boolean {
  const short = one.length <= other.length ? one : other;
  const long = short === one ? other : one;
  const isEqual = short.length === long.length;
  // Each word as one bit, because there are at most `MAX_WORDS`. This runs more often than anything
  // else, so it creates no objects.
  /** The words of the longer name that have a partner. */
  let taken = 0;
  /** The words of the shorter one that have none yet. */
  let rest = 0;
  let sharesWord = false;
  for (let index = 0; index < short.length; index++) {
    const word = short[index];
    if (!word) continue;
    let isFound = false;
    for (let at = 0; at < long.length && !isFound; at++) {
      const it = long[at];
      if (!it || taken & (1 << at)) continue;
      if (--budget.left < 0) return false;
      if (!isSame(word, it)) continue;
      taken |= 1 << at;
      isFound = true;
      sharesWord ||= word.isWhole && it.isWhole;
    }
    if (isFound) continue;
    if (!word.isBeginning && !isEqual) return false;
    rest |= 1 << index;
  }
  if (!sharesWord) return false;
  while (rest !== 0) {
    // The longest beginning fits to the fewest words, so it chooses first.
    let word: Word | undefined;
    let chosen = 0;
    for (let index = 0; index < short.length; index++) {
      const it = short[index];
      if (!it || !(rest & (1 << index)) || (word && lengthOf(it) <= lengthOf(word))) continue;
      word = it;
      chosen = index;
    }
    if (!word) return false;
    rest &= ~(1 << chosen);
    let isFound = false;
    for (let at = 0; at < long.length && !isFound; at++) {
      const it = long[at];
      if (!it || taken & (1 << at)) continue;
      if (--budget.left < 0) return false;
      if (!begins(word, it) && !(isEqual && begins(it, word))) continue;
      taken |= 1 << at;
      isFound = true;
    }
    if (!isFound) return false;
  }
  return true;
}

/**
 * Whether two names have the same words, whatever their order. `Müller` can stand for two different
 * words, so the first one that fits may be the wrong one. Then the words change places.
 */
function isSameName(one: Word[], other: Word[], budget: Budget): boolean {
  if (one.length !== other.length) return false;
  const partnerOf: (Word | undefined)[] = [];
  const tried = new Uint8Array(other.length);
  const findPlace = (word: Word): boolean => {
    for (let at = 0; at < other.length; at++) {
      if (--budget.left < 0) return false;
      const it = other[at];
      if (!it || tried[at] || !isSame(word, it)) continue;
      tried[at] = 1;
      const partner = partnerOf[at];
      if (partner && !findPlace(partner)) continue;
      partnerOf[at] = word;
      return true;
    }
    return false;
  };
  return one.every((word) => {
    tried.fill(0);
    return findPlace(word);
  });
}

/** The same for two names whenever they have the same words. Others can share it, but hardly do. */
const roughly = (words: Word[]) =>
  words
    .map(({ keys }) => (keys[0] ?? '').replace(/([aou])e+/g, '$1'))
    .sort()
    .join(' ');

/**
 * The first letters of all words, each as one bit. Words that fit to each other begin with the same
 * letter. So this rules out most names with a single comparison.
 */
const initialsOf = (words: Word[]) =>
  words.reduce((bits, { keys }) => bits | (1 << ((keys[0]?.charCodeAt(0) ?? 0) % 32)), 0);

function addTo<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
  const found = map.get(key);
  if (found) found.push(value);
  else map.set(key, [value]);
}

/** What one name leads to. Only its strongest level counts. */
interface Found {
  isCertain: boolean;
  households: Set<number>;
}
/** `nothing` is an answer. `unfinished` is none: another household might fit as well. */
type Search = Found | 'nothing' | 'unfinished';

/** What a response contains that is compared. */
export interface Names {
  own: string;
  companions: string[];
}

export interface Comparison {
  suggestion?: Suggestion;
  /** How many steps it took, at most `MAX_STEPS`. */
  steps: number;
  /** False when there is no suggestion because the steps did not suffice. */
  isFinished: boolean;
}

/** All people on the list with exactly this name. They are compared together. */
interface Group extends Name {
  households: number[];
  /** The last name that this one was compared with, so that it happens only once. */
  round: number;
}
/** People who share a word, and whose names are as long and have the same first letters. */
interface Shelf {
  length: number;
  initials: number;
  groups: Group[];
}

/** Reads the list once, so that many responses can be compared with it. */
export function createMatcher(
  households: { id: string; people: { name: string }[] }[]
): (names: Names) => Comparison {
  const numbers = new Map<string, number>();
  const numberOf = (key: string) => {
    const number = numbers.get(key) ?? numbers.size;
    numbers.set(key, number);
    return number;
  };
  let round = 0;
  const groups = new Map<string, Group>();
  for (const [household, { people }] of households.entries()) {
    for (const { name } of people) {
      const { words, isFull } = readName(name, numberOf);
      if (words.length === 0) continue;
      const text = JSON.stringify([isFull, words]);
      const group = groups.get(text) ?? { words, isFull, households: [], round };
      if (group.households.at(-1) !== household) group.households.push(household);
      groups.set(text, group);
    }
  }
  const byName = new Map<string, Group[]>();
  const byWord = new Map<string, Map<string, Shelf>>();
  for (const group of groups.values()) {
    const { words } = group;
    const shelf: Shelf = { length: words.length, initials: initialsOf(words), groups: [] };
    const place = `${shelf.length} ${shelf.initials}`;
    addTo(byName, roughly(words), group);
    for (const key of new Set(words.flatMap(({ keys, isWhole }) => (isWhole ? keys : [])))) {
      const shelves = byWord.get(key) ?? new Map<string, Shelf>();
      byWord.set(key, shelves);
      const found = shelves.get(place);
      if (found) found.groups.push(group);
      else shelves.set(place, { ...shelf, groups: [group] });
    }
  }

  /** Adds all households of a group. */
  const collect = (found: Set<number>, group: Group, budget: Budget) => {
    budget.left -= group.households.length;
    for (const household of group.households) found.add(household);
  };

  /** Searches for people with exactly this name. */
  const searchFull = (text: string, budget: Budget): Search => {
    const { words, isFull } = readName(text, numberOf);
    if (!isFull) return 'nothing';
    const found = new Set<number>();
    let isCertain = false;
    for (const group of byName.get(roughly(words)) ?? []) {
      if (budget.left < 0) return 'unfinished';
      if (!isSameName(words, group.words, budget)) continue;
      // «Anna-Lena» alone is no full name, but means the same people as «Anna Lena».
      isCertain ||= group.isFull;
      collect(found, group, budget);
    }
    if (budget.left < 0) return 'unfinished';
    return isCertain ? { isCertain, households: found } : 'nothing';
  };

  /** Searches for people whose name has this one as a part, or is a part of it. */
  const searchPart = (text: string, budget: Budget): Search => {
    const { words } = readName(text, numberOf);
    const initials = initialsOf(words);
    const found = new Set<number>();
    let shelves = 0;
    round++;
    for (const key of new Set(words.flatMap(({ keys, isWhole }) => (isWhole ? keys : [])))) {
      for (const shelf of byWord.get(key)?.values() ?? []) {
        if (++shelves % SHELVES_PER_STEP === 0 && --budget.left < 0) return 'unfinished';
        const [few, many] =
          words.length <= shelf.length ? [initials, shelf.initials] : [shelf.initials, initials];
        if ((few & ~many) !== 0) continue;
        for (const group of shelf.groups) {
          if (--budget.left < 0) return 'unfinished';
          if (group.round === round) continue;
          group.round = round;
          if (isPart(words, group.words, budget)) collect(found, group, budget);
        }
      }
    }
    if (budget.left < 0) return 'unfinished';
    return found.size > 0 ? { isCertain: false, households: found } : 'nothing';
  };

  /** Remembers what a name has led to, because families often send the same ones. */
  const once = (search: (text: string, budget: Budget) => Search) => {
    const known = new Map<string, { result: Search; steps: number }>();
    return (text: string, budget: Budget): Search => {
      const before = known.get(text);
      if (before) {
        // It costs the same again. So nothing depends on the other responses.
        budget.left -= before.steps;
        return budget.left < 0 ? 'unfinished' : before.result;
      }
      const { left } = budget;
      const result = search(text, budget);
      if (result !== 'unfinished') known.set(text, { result, steps: left - budget.left });
      return result;
    };
  };
  const findFull = once(searchFull);
  const findPart = once(searchPart);

  const suggestion = (level: Suggestion['level'], found: Iterable<number>): Suggestion => ({
    level,
    households: [...found].sort((a, b) => a - b).map((index) => households[index]?.id ?? '')
  });
  const suggest = (names: string[], budget: Budget): Suggestion | 'nothing' | 'unfinished' => {
    // Any of these could decide, so all of them have to be known.
    const full = names.map((name) => findFull(name, budget));
    if (full.includes('unfinished')) return 'unfinished';
    const certain = new Set(
      full.flatMap((it) => (typeof it === 'string' ? [] : [...it.households]))
    );
    if (certain.size === 1 && full[0] !== 'nothing') return suggestion('certain', certain);

    // Only the strongest level of a name counts.
    const all = full.map((it, index) =>
      it === 'nothing' ? findPart(names[index] ?? '', budget) : it
    );
    const [own] = all;
    // Nobody belongs to a companion as long as the own name may lead to somebody else.
    if (own === undefined || own === 'unfinished') return 'unfinished';
    const isComplete = !all.includes('unfinished');
    if (certain.size === 0 && !isComplete) return 'unfinished';
    const found = all.filter((it) => typeof it !== 'string');
    const strongest =
      certain.size > 0 ? certain : new Set(found.flatMap((it) => [...it.households]));
    if (strongest.size === 0) return 'nothing';
    // Somebody who is expected elsewhere may only bring a guest of another household.
    if (own !== 'nothing' && ![...own.households].some((it) => strongest.has(it))) {
      return suggestion('several', new Set([...strongest, ...own.households]));
    }
    if (strongest.size === 1) {
      return suggestion(certain.size > 0 ? 'certain' : 'likely', strongest);
    }
    const common = isComplete
      ? [...strongest].filter((it) => found.every(({ households }) => households.has(it)))
      : [];
    if (common.length === 1) return suggestion('likely', common);
    return suggestion('several', common.length > 0 ? common : strongest);
  };

  return ({ own, companions }) => {
    const budget: Budget = { left: MAX_STEPS };
    // Neither the order of the companions nor the same name twice means anything.
    const result = suggest([...new Set([own, ...companions.toSorted()])], budget);
    return {
      ...(typeof result !== 'string' && { suggestion: result }),
      steps: MAX_STEPS - Math.max(0, budget.left),
      isFinished: result !== 'unfinished'
    };
  };
}
