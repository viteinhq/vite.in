import { createHmac } from 'node:crypto';
import type { Household } from '#lib/expected.ts';
import { stateOfPeople } from './expected-state.ts';
import { digest } from './response-state.ts';

/** The most personal links of one household that are valid at the same time. */
export const MAX_LINKS = 10;

/** Whose oldest link is revoked when each of them gets another one. */
export const atLimit = <Entry extends { valid: number }>(links: Map<string, Entry>): string[] =>
  [...links].filter(([, { valid }]) => valid >= MAX_LINKS).map(([id]) => id);

/**
 * What the host has seen before all households get a link: which there are, their names, which of them lose an older
 * one, and how many links have been revoked so far. Another text means that the page no longer shows how things are.
 */
export const stateOfLinks = (households: Household[], retired: string[], revoked: number): string =>
  digest([
    households.map(({ id, people }) => [id, stateOfPeople(people)]),
    retired.toSorted(),
    revoked
  ]);

/**
 * The secret part of the link for a household, from the one-time value of a form. That has 256
 * random bits, so nobody can guess one. The same form always leads to the same links. So sending it
 * twice creates them once, and gives back the same file, although the database knows only hashes.
 */
export const tokenFor = (key: string, householdId: string): string =>
  createHmac('sha256', key).update(householdId).digest('base64url');
