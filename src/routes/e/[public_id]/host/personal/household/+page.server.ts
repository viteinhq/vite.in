import { error, fail } from '@sveltejs/kit';
import { may } from '#lib/event-rules.ts';
import { formatMoment } from '#lib/event-time.ts';
import { matchLocale } from '#lib/locale.ts';
import { reminderText } from '#lib/reminder.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import {
  canRemindOf,
  createLink,
  occasionOf,
  readHouseholdLinks,
  revokeLinks
} from '#lib/server/db/guest-links.ts';
import { idFrom, readText, requireRight, resultOf } from '#lib/server/expected-page.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { finish, takeDone } from '#lib/server/host-page.ts';
import { MAX_LINKS } from '#lib/server/personal-state.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import { shareText } from '#lib/share.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The host comes from the households without a response, and wants to remind this one. */
const isForReminder = ({ url }: RequestEvent) => url.searchParams.get('for') === 'reminder';

type Hosted = Awaited<ReturnType<typeof requireHost>>['hosted'];

/** What a personal link can remind this household of now. */
async function readOccasion({ id: eventId, phase }: Hosted, id: string) {
  const found = await readHouseholdLinks(getDatabase(), eventId, id);
  const occasion = found && occasionOf(found.responses);
  const isPossible = occasion && occasion !== 'settled' && occasion !== 'elsewhere';
  return {
    found,
    occasion: isPossible && canRemindOf(occasion, phase) ? occasion : undefined
  };
}

/** The personal links of one household. */
export const load: PageServerLoad = async (event) => {
  const { token, hosted } = await requireHost(event, event.params.public_id);
  const id = idFrom(event);
  const { found, occasion } = await readOccasion(hosted, id);
  if (!found) finish(event, 'gone', 'expected');
  const { people, links, responses } = found;
  return {
    ...{ id, people, max: MAX_LINKS },
    state: stateOfPeople(people),
    links: links && {
      valid: links.valid,
      lastAt: formatMoment(links.lastAt, hosted.timezone, event.locals.locale)
    },
    /** The host can remove them, to end the access to them, too. */
    responses: responses.map(({ id, guestName }) => ({ id, guestName })),
    /** A personal link shows none of the others. */
    hasOnlyOthers: responses.length > 0 && !responses.some(({ via }) => via),
    phase: hosted.phase,
    canCreate: may('link', hosted.phase),
    isForReminder: isForReminder(event),
    canRemind: occasion !== undefined,
    invitationLocale: matchLocale(hosted.locale) ?? event.locals.locale,
    /** So that the page can tell when it gets into a text. */
    hostToken: token,
    // Part of the form, so that sending it twice does not create two links.
    token: newToken(),
    done: takeDone(event, 'personal')
  };
};

export const actions: Actions = {
  /** Creates one more link. Only this answer contains it, and nobody can read it again. */
  create: async (event) => {
    const form = await readForm(event.request);
    const { token: hostToken, hosted } = await requireHost(event, event.params.public_id);
    const right = await requireRight(event);
    const id = idFrom(event);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const reminds = isForReminder(event);
    const result = resultOf(
      event,
      await createLink(getDatabase(), right, id, token, {
        ...{ state: readText(form, 'state'), reminds }
      })
    );
    if (result === 'gone') finish(event, 'gone', 'expected');
    if (result !== 'created') return fail(409, { reason: result });
    const locale = matchLocale(hosted.locale) ?? event.locals.locale;
    const { occasion } = await readOccasion(hosted, id);
    return {
      link: `${event.url.origin}/p/${token}`,
      message:
        reminds && occasion
          ? reminderText(occasion, hosted, locale, hostToken)
          : shareText(hosted, locale, hostToken, 'personal')
    };
  },
  /** Revokes all links of this household at once. Twice does no harm. */
  revoke: async (event) => {
    await readForm(event.request);
    const right = await requireRight(event);
    const id = idFrom(event);
    const result = await revokeLinks(getDatabase(), right, id);
    if (!result) error(404);
    if (result === 'gone') finish(event, 'gone', 'expected');
    finish(event, 'revoked', 'personal', `/household?id=${id}`);
  }
};
