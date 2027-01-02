import { error, fail } from '@sveltejs/kit';
import { lastChange } from '#lib/confirmation.ts';
import { may } from '#lib/event-rules.ts';
import { formatMoment } from '#lib/event-time.ts';
import { MAX_HOUSEHOLDS } from '#lib/expected.ts';
import { matchLocale } from '#lib/locale.ts';
import { groupReminder, reminderText, type Occasion } from '#lib/reminder.ts';
import { readForm } from '#lib/server/body.ts';
import { readMissing } from '#lib/server/db/assignments.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { markReminded } from '#lib/server/db/expected.ts';
import { canRemindOf } from '#lib/server/db/guest-links.ts';
import {
  deadlineOfHost,
  finish,
  reminderFilter,
  requirePublished,
  takeDone
} from '#lib/server/host-page.ts';
import { GROUPS, type Answer, type Group } from '#lib/server/missing.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** How many responses stand at a household, and how many without one stand in a group. */
const MAX_ANSWERS = 3;
const MAX_LOOSE = 50;

const isOccasion = (group: Group): group is Occasion => group !== 'probable';
/** Somebody has a link of their own to change or confirm the response. */
const canAct = (answers: Answer[]) => answers.some(({ addedByHost }) => !addedByHost);
const shown = ({ id, guestName, status }: Answer) => ({ id, guestName, status });

/** Who has not responded, and who has not decided. Shows suggestions, but assigns nothing. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const { locale } = event.locals;
  const { phase, timezone } = hosted;
  // Guests read the texts, so they have their language and not the one of the host.
  const invitationLocale = matchLocale(hosted.locale) ?? locale;
  const silenceIsNo = hosted.late && hosted.silenceMeans === 'no';
  const { groups, loose, sure, most, hasList } = await readMissing(
    ...([getDatabase(), hosted.id, silenceIsNo] as const)
  );
  const filter = reminderFilter(event);
  const all = GROUPS.flatMap((group) => groups[group]);
  const reminded = all.filter(({ household }) => household.remindedAt !== null).length;
  const canRemind = may('remind', phase);
  /** Whether a reminder leads to something that these guests can still do, see `RULES`. */
  const isOffered = (group: Occasion) =>
    canRemind && may(group === 'unconfirmed' ? 'confirm' : 'respond', phase);
  /** Somebody without a response needs the open link for one, or else a personal one. */
  const hasText = (group: Occasion) => isOffered(group) && (group !== 'open' || hosted.openReplies);
  /** A personal link leads to what this household still has to do, see `occasionOf`. */
  const isPersonal = (group: Group, answers: Answer[]) =>
    isOccasion(group) &&
    canRemindOf(group, phase) &&
    (group === 'open' || answers.some(({ via }) => via));
  const looseOf = (group: Group) => (group === 'maybe' || group === 'unconfirmed' ? group : null);

  /** What the text for everybody asks for. Without a list, somebody may always be missing. */
  const occasions = (['open', 'maybe', 'unconfirmed'] as const).filter((occasion) => {
    if (!isOffered(occasion)) return false;
    if (occasion === 'open') {
      // Without a list, nobody has a personal link that the text could mean.
      if (!hosted.openReplies && !hasList) return false;
      const isUnclear = groups.probable.some((it) => it.isOneOfSeveral);
      return !hasList || groups.open.length > 0 || isUnclear;
    }
    return canAct([...groups[occasion].flatMap((it) => it.answers), ...loose[occasion]]);
  });

  return {
    ...{ sure, most, hasList, filter, canRemind, silenceIsNo },
    isCancelled: phase === 'cancelled',
    canExpect: may('expect', phase),
    /** Says nothing about responses without a household. */
    hasEverybodyResponded: hasList && groups.open.length + groups.probable.length === 0,
    deadline: deadlineOfHost(hosted, locale),
    isReinstated: lastChange(hosted)?.reason === 'reinstated',
    counts: { all: all.length, yes: reminded, no: all.length - reminded },
    forGroup:
      occasions.length > 0
        ? groupReminder(occasions, hosted, invitationLocale, right.token)
        : undefined,
    groups: GROUPS.map((group) => {
      const looseGroup = looseOf(group);
      const withoutHousehold = looseGroup ? loose[looseGroup] : [];
      const entries = groups[group].filter(
        ({ household }) => !filter || (household.remindedAt !== null) === (filter === 'yes')
      );
      return {
        group,
        /** As many as this part of the list has. */
        total: entries.length + (filter ? 0 : withoutHousehold.length),
        /** They cannot do anything, because the host takes no responses. */
        isClosed: isOccasion(group) && canRemind && !isOffered(group),
        /** Only a personal link helps, because the open one is for viewing only. */
        onlyPersonal: group === 'open' && isOffered(group) && !hasText(group),
        canMark: isOccasion(group) && isOffered(group),
        /** The text, unless these guests can no longer do what it asks for. */
        text:
          isOccasion(group) && hasText(group)
            ? reminderText(group, hosted, invitationLocale, right.token)
            : undefined,
        households: entries.map(({ household, answers, isOneOfSeveral }) => ({
          ...{ id: household.id, people: household.people, isOneOfSeveral },
          answers: answers.slice(0, MAX_ANSWERS).map(shown),
          more: Math.max(0, answers.length - MAX_ANSWERS),
          canAct: group === 'open' || canAct(answers),
          isPersonal: isPersonal(group, answers),
          reminded:
            household.remindedAt !== null
              ? formatMoment(household.remindedAt, timezone, locale)
              : undefined
        })),
        // Nobody can note a reminder for them, so they belong to neither part.
        loose: filter
          ? []
          : withoutHousehold
              .slice(0, MAX_LOOSE)
              .map((it) => ({ ...shown(it), canAct: canAct([it]) })),
        moreLoose: filter ? 0 : Math.max(0, withoutHousehold.length - MAX_LOOSE)
      };
    }),
    invitation: `${event.url.origin}/e/${right.publicId}`,
    invitationLocale,
    /** So that the page can tell when it gets into a text. */
    token: right.token,
    done: takeDone(event, 'missing')
  };
};

export const actions: Actions = {
  /** Notes that the host has reminded these households. Twice does no harm. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { right } = await requirePublished(event);
    const ids = form.getAll('household');
    if (ids.length === 0) return fail(400, { problem: 'missing' as const });
    if (ids.length > MAX_HOUSEHOLDS || !ids.every(isUuid)) error(400);
    const result = await markReminded(getDatabase(), right, ids);
    if (!result) error(404);
    // The page says why.
    if (result === 'closed') return fail(409, { problem: 'closed' as const });
    const filter = reminderFilter(event);
    const query = filter ? `?reminded=${filter}` : '';
    finish(event, result === 'all' ? 'reminded' : 'reminded_some', 'missing', query);
  }
};
