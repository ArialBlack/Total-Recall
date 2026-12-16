import 'server-only';
import { z } from 'zod';
import type { Prisma, UserSettings as SettingsRow } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { AiSwitches, FeedView, InstructionKey, UserSettings } from '@/ui/types';

/** An IANA zone the runtime knows ("Europe/Moscow", "America/New_York", "UTC") */
export function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z.string().min(1).max(64).refine(isTimeZone, 'Unknown time zone');

/** AI switch → column */
const SWITCHES = {
  summary: 'aiSummary',
  tags: 'aiTags',
  category: 'aiCategory',
  ocr: 'aiOcr',
  web: 'aiWeb',
} as const satisfies Record<keyof AiSwitches, keyof SettingsRow>;

/** Instruction → column */
const INSTRUCTIONS = {
  tagging: 'taggingInstructions',
  categorization: 'categorizationInstructions',
  vision: 'visionInstructions',
  url: 'urlInstructions',
  file: 'fileInstructions',
  text: 'textInstructions',
} as const satisfies Record<InstructionKey, keyof SettingsRow>;

export const INSTRUCTION_MAX = 2000;

const FEED_VIEWS = ['grid', 'list', 'timeline'] as const satisfies readonly FeedView[];
const isFeedView = (v: string | null | undefined): v is FeedView => FEED_VIEWS.includes(v as FeedView);

const switchKeys = Object.keys(SWITCHES) as (keyof AiSwitches)[];
const instructionKeys = Object.keys(INSTRUCTIONS) as InstructionKey[];

export const settingsPatchSchema = z
  .object({
    timezone: timezoneSchema,
    feedView: z.enum(FEED_VIEWS),
    ai: z.object(Object.fromEntries(switchKeys.map((k) => [k, z.boolean()]))).partial().strict(),
    // null or "" — back to the default
    instructions: z
      .object(Object.fromEntries(instructionKeys.map((k) => [k, z.string().trim().max(INSTRUCTION_MAX).nullable()])))
      .partial()
      .strict(),
  })
  .partial()
  .strict();

/** Settings of a user who never changed anything */
const DEFAULTS = { aiSummary: true, aiTags: true, aiCategory: true, aiOcr: true, aiWeb: true } as const;

function toView(s: SettingsRow | null): UserSettings {
  const row = s ?? { ...DEFAULTS, timezone: null };
  const instructions: UserSettings['instructions'] = {};
  for (const k of instructionKeys) {
    const v = s?.[INSTRUCTIONS[k]];
    if (v) instructions[k] = v;
  }
  return {
    timezone: row.timezone ?? undefined,
    feedView: isFeedView(s?.feedView) ? s.feedView : undefined,
    ai: Object.fromEntries(switchKeys.map((k) => [k, row[SWITCHES[k]]])) as unknown as AiSwitches,
    instructions,
  };
}

export async function getSettings(userId: string): Promise<UserSettings> {
  return toView(await prisma.userSettings.findUnique({ where: { userId } }));
}

export async function updateSettings(userId: string, input: unknown): Promise<UserSettings> {
  const patch = settingsPatchSchema.parse(input);
  const data: Prisma.UserSettingsUncheckedUpdateInput = {};
  if (patch.timezone !== undefined) data.timezone = patch.timezone;
  if (patch.feedView !== undefined) data.feedView = patch.feedView;
  for (const [k, v] of Object.entries(patch.ai ?? {})) data[SWITCHES[k as keyof AiSwitches]] = v as boolean;
  for (const [k, v] of Object.entries(patch.instructions ?? {})) data[INSTRUCTIONS[k as InstructionKey]] = (v as string | null) || null;
  const create = { ...data, userId } as Prisma.UserSettingsUncheckedCreateInput;
  const s = await prisma.userSettings.upsert({ where: { userId }, create, update: data });
  return toView(s);
}

/**
 * The calendar day and year of `now` in a zone: what "today" means to the user.
 * Without a known zone — UTC.
 */
export function todayIn(tz: string | undefined, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz && isTimeZone(tz) ? tz : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, year: Number(get('year')) };
}
