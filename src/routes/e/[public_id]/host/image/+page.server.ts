import { error, fail, redirect } from '@sveltejs/kit';
import { matchLocale } from '#lib/locale.ts';
import {
  pictureOf,
  type PictureProblem,
  type PictureProblems,
  type PictureValues
} from '#lib/picture.ts';
import { hostToken, rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { changePicture, findOwnPicture, removePicture } from '#lib/server/db/pictures.ts';
import { deleteFilesSoon } from '#lib/server/jobs.ts';
import {
  leaveUpload,
  maxPictureSize,
  orBusy,
  readDetails,
  readFile,
  readUpload,
  savePicture
} from '#lib/server/picture-upload.ts';
import { renewPreview } from '#lib/server/previews.ts';
import { designOf } from '#lib/ui/themes.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Shows the picture as guests see it, with the form to upload, change or remove it. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { hosted } = await requireHost(event, publicId);
  const stored = await findOwnPicture(getDatabase(), hosted.id);
  return {
    editable: hosted.editable,
    isDraft: hosted.status === 'draft',
    /** Part of the forms, so that they only change the picture that the host has seen. */
    id: stored?.id,
    picture: pictureOf(publicId, stored),
    invitationDesign: designOf(hosted.theme, hosted.themeVariant),
    invitationLocale: matchLocale(hosted.locale) ?? event.locals.locale,
    maxSize: maxPictureSize()
  };
};

/** Problems that do not come from what the host has entered. */
const STATUS: Partial<Record<PictureProblem, number>> = { large: 413, busy: 503, storage: 503 };

/** What the page shows after a form that changed nothing. */
interface Rejected {
  /** Missing when the server has not read the form. Without scripts, it then shows what is stored. */
  values?: PictureValues;
  problems?: PictureProblems;
  /** The page explains it, because `editable` is false now. */
  closed?: true;
  /** Somebody else has replaced or removed the picture. */
  gone?: true;
}
const reject = (status: number, reason: Rejected) => fail(status, reason);
const rejectPicture = (picture: PictureProblem, values?: PictureValues) =>
  reject(STATUS[picture] ?? 400, { values, problems: { picture } });

/** Reads the form of an upload and stores what it contains. Nothing of it is in memory afterwards. */
async function store(event: RequestEvent) {
  const publicId = event.params.public_id;
  // Before the form, unlike everywhere else: without the right to it, nobody reads the picture.
  const { token, hosted } = await requireHost(event, publicId);
  if (!hosted.editable) return reject(409, { closed: true });
  const form = await readUpload(event.request);
  if (form === 'closed') return reject(409, { closed: true });
  if (typeof form === 'string') return rejectPicture(form);

  const { details, values, problems } = readDetails(form);
  const file = readFile(form);
  const id = form.get('id');
  /** What the form is about: a new picture, or the one that the page has shown. */
  const subject = file ?? (isUuid(id) ? id : undefined);
  if (subject === undefined || subject === 'several') problems.picture = 'missing';
  if (!details || subject === undefined || subject === 'several') {
    return reject(400, { values, problems });
  }

  const { retentionDays } = readConfig();
  const right = { publicId, token, retentionDays };
  const saved =
    typeof subject === 'string'
      ? await orBusy(changePicture(getDatabase(), right, subject, details))
      : await savePicture(subject, right, details, event.request.signal);
  if (!saved) error(404);
  if (saved === 'closed') return reject(409, { closed: true });
  if (saved === 'gone') return reject(409, { values, gone: true });
  if (typeof saved === 'string') return rejectPicture(saved, values);
  return { saved, token };
}

export const actions: Actions = {
  /** Stores a new picture. Without a file, it only changes the text and the crop. */
  upload: async (event) => {
    const stored = await store(event);
    if (!('saved' in stored)) return stored;
    rememberToken(event, 'host', stored.token, stored.saved);
    // The picture for chats takes a while. The next upload need not wait for it.
    leaveUpload(event.request);
    await renewPreview(stored.saved);
    // The browser moves to the picture and focuses it.
    redirect(303, `/e/${event.params.public_id}/host/image#picture`);
  },

  /** Removes the picture at once, whatever the state of the event is. Twice does no harm. */
  remove: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const token = hostToken(event);
    if (!token) error(404);
    const id = form.get('id');
    const { retentionDays } = readConfig();
    const right = { publicId, token, retentionDays };
    const removed = isUuid(id) ? await orBusy(removePicture(getDatabase(), right, id)) : undefined;
    if (!removed) error(404);
    if (removed === 'busy') return rejectPicture(removed);
    deleteFilesSoon();
    rememberToken(event, 'host', token, removed);
    await renewPreview(removed);
    redirect(303, `/e/${publicId}/host/image#picture`);
  }
};
