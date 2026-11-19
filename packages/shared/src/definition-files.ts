import * as z from 'zod/mini';

import { DEFINITION_NAME, DEFINITION_NAME_ERROR } from './definition-name';

/** A subagent's or council's file size on disk, in bytes, which the catalogs refuse to read past. */
export const DEFINITION_FILE_LIMIT = 64_000;

export const ProjectPathSchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const NewDefinitionNameSchema = z
  .string()
  .check(z.regex(DEFINITION_NAME, DEFINITION_NAME_ERROR));

export const DefinitionTextSchema = z.string().check(z.maxLength(DEFINITION_FILE_LIMIT));
