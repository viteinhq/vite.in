// Finds the households that a response probably belongs to. Only the host ever sees the result, and
// nothing follows from it on its own. A wrong household does more harm than none. So typing errors
// are never guessed, and wherever a rule leaves a doubt, the more careful level counts.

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
  /** Neither a number nor shortened, as far as one can tell. */
  isWhole: boolean;
  /** May stand for a longer word that begins with it. */
  isBeginning: boolean;
}
interface Name {
  words: Word[];
  /** All spellings of the whole name, whatever the order of its words. Empty for a part of a name. */
  full: string[];
}

/** Longer names are no names. This also bounds the time for one that somebody has made up. */
const MAX_WORDS = 12;
/** With more words that have two spellings, the whole name is written in one or the other way. */
const MAX_SPELLINGS = 8;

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

/** All spellings of a whole name, each as its words in the order of the alphabet. */
function spellingsOf(words: Word[]): string[] {
  const join = (keys: string[]) => keys.toSorted().join(' ');
  const count = words.reduce((product, { keys }) => product * keys.length, 1);
  if (count > MAX_SPELLINGS) {
    return [0, 1].map((way) => join(words.map(({ keys }) => keys[way] ?? keys[0] ?? '')));
  }
  let all: string[][] = [[]];
  for (const { keys } of words) all = all.flatMap((rest) => keys.map((key) => [...rest, key]));
  return [...new Set(all.map(join))];
}

function readName(text: string): Name {
  const letters = text
    .replace(INVISIBLE, '')
    .replace(APOSTROPHE, '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(SPECIAL, (letter) => LETTERS[letter] ?? letter);
  const found = [...letters.matchAll(WORD)];
  if (found.length > MAX_WORDS) return { words: [], full: [] };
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
    return { keys, isWhole, isBeginning };
  });
  return { words, full: whole > 1 ? spellingsOf(words) : [] };
}

const isSame = (a: Word, b: Word) => a.keys.some((key) => b.keys.includes(key));
const begins = (a: Word, b: Word) =>
  a.isBeginning && a.keys.some((start) => b.keys.some((key) => key.startsWith(start)));
const lengthOf = ({ keys }: Word) => keys[0]?.length ?? 0;

/**
 * Whether the shorter name can be a part of the longer one. Each of its words is either the same as
 * one there or the beginning of one, and at least one whole word is the same.
 */
function isPart(one: Word[], other: Word[]): boolean {
  const [short, long] = one.length <= other.length ? [one, other] : [other, one];
  const isFree = long.map(() => true);
  const take = (fits: (word: Word) => boolean) => {
    const at = long.findIndex((word, index) => isFree[index] && fits(word));
    if (at >= 0) isFree[at] = false;
    return long[at];
  };
  const rest: Word[] = [];
  let sharesWord = false;
  for (const word of short) {
    const same = take((it) => isSame(word, it));
    if (same) sharesWord ||= word.isWhole && same.isWhole;
    else if (word.isBeginning || short.length === long.length) rest.push(word);
    else return false;
  }
  if (!sharesWord) return false;
  // The longest beginning fits to the fewest words, so it chooses first.
  return rest
    .sort((a, b) => lengthOf(b) - lengthOf(a))
    .every((word) =>
      take((it) => begins(word, it) || (short.length === long.length && begins(it, word)))
    );
}

/** What one name leads to. Only its strongest level counts. */
interface Found {
  isCertain: boolean;
  households: Set<number>;
}

/**
 * The first letters of all words, each as one bit. Words that fit to each other begin with the same
 * letter. So this rules out most names with a single comparison.
 */
const initialsOf = (words: Word[]) =>
  words.reduce((bits, { keys }) => bits | (1 << ((keys[0]?.charCodeAt(0) ?? 0) % 32)), 0);

const add = <Key>(map: Map<Key, Set<number>>, key: Key, value: number) => {
  const found = map.get(key);
  if (found) found.add(value);
  else map.set(key, new Set([value]));
};

/** What a response contains that is compared. */
export interface Names {
  own: string;
  companions: string[];
}

interface Person {
  words: Word[];
  initials: number;
  household: number;
  /** The last name that this person was compared with, so that it happens only once. */
  round: number;
}

/** Reads the list once, so that many responses can be compared with it. */
export function createMatcher(
  households: { id: string; people: { name: string }[] }[]
): (names: Names) => Suggestion | undefined {
  let round = 0;
  const byFullName = new Map<string, Set<number>>();
  /** The people with a whole word. */
  const byWord = new Map<string, Person[]>();
  for (const [household, { people: members }] of households.entries()) {
    for (const { name } of members) {
      const { words, full } = readName(name);
      for (const spelling of full) add(byFullName, spelling, household);
      const person: Person = { words, initials: initialsOf(words), household, round };
      for (const { keys, isWhole } of words) {
        if (!isWhole) continue;
        for (const key of keys) {
          const found = byWord.get(key);
          if (found) found.push(person);
          else byWord.set(key, [person]);
        }
      }
    }
  }

  const find = (text: string): Found | undefined => {
    const { words, full } = readName(text);
    const same = full.flatMap((spelling) => [...(byFullName.get(spelling) ?? [])]);
    if (same.length > 0) return { isCertain: true, households: new Set(same) };
    const initials = initialsOf(words);
    const found = new Set<number>();
    round++;
    for (const { keys, isWhole } of words) {
      if (!isWhole) continue;
      for (const key of keys) {
        for (const person of byWord.get(key) ?? []) {
          if (person.round === round) continue;
          person.round = round;
          const [few, many] =
            words.length <= person.words.length
              ? [initials, person.initials]
              : [person.initials, initials];
          if ((few & ~many) !== 0 || found.has(person.household)) continue;
          if (isPart(words, person.words)) found.add(person.household);
        }
      }
    }
    return found.size > 0 ? { isCertain: false, households: found } : undefined;
  };
  const known = new Map<string, Found | undefined>();
  const findOnce = (text: string) => {
    if (!known.has(text)) known.set(text, find(text));
    return known.get(text);
  };

  return ({ own, companions }) => {
    const ofOwn = findOnce(own);
    const all = [ofOwn, ...companions.map(findOnce)].filter((it) => it !== undefined);
    if (all.length === 0) return undefined;
    const suggest = (level: Suggestion['level'], found: Iterable<number>): Suggestion => ({
      level,
      households: [...found].sort((a, b) => a - b).map((index) => households[index]?.id ?? '')
    });
    const isCertain = all.some((it) => it.isCertain);
    const strongest = new Set(
      all.filter((it) => it.isCertain === isCertain).flatMap((it) => [...it.households])
    );
    // Somebody who is expected elsewhere may only bring a guest of another household.
    if (ofOwn && ![...ofOwn.households].some((it) => strongest.has(it))) {
      return suggest('several', new Set([...strongest, ...ofOwn.households]));
    }
    if (strongest.size === 1) return suggest(isCertain ? 'certain' : 'likely', strongest);
    const common = [...strongest].filter((it) => all.every(({ households }) => households.has(it)));
    if (common.length === 1) return suggest('likely', common);
    return suggest('several', common.length > 0 ? common : strongest);
  };
}
