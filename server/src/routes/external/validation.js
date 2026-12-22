/**
 * Query and params schemas for the external-data routes (weather, air quality,
 * wger and TheMealDB). requestValidationService.js validates a request against
 * them.
 */
import { z } from "zod";
import { toNumberInput } from "../../services/http/apiSchemaService.js";

/**
 * A coordinate to two decimals, about 1 km. The upstream answers are cached on
 * the coordinates asked for, so nearby callers share one entry and a caller
 * cannot spend a quota by asking for ever finer points.
 * @param {number} value
 */
const toTwoDecimals = (value) => Math.round(value * 100) / 100;

// A coordinate is read through toNumberInput, not z.coerce: Number("") is 0, a
// real place, so an empty one would be fetched for rather than refused.
export const coordinateQuerySchema = z
  .object({
    latitude: z.preprocess(toNumberInput, z.number().min(-90).max(90).transform(toTwoDecimals)),
    longitude: z.preprocess(toNumberInput, z.number().min(-180).max(180).transform(toTwoDecimals))
  })
  .passthrough();

export const airQualityQuerySchema = coordinateQuerySchema
  .extend({
    radiusKm: z.coerce.number().min(1).max(100).optional()
  })
  .passthrough();

const queryMultiValueSchema = z.union([
  z.string().trim().min(1),
  z.number(),
  z.array(z.union([z.string().trim().min(1), z.number()])).min(1)
]);

export const wgerExercisesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(80).optional(),
    offset: z.coerce.number().int().min(0).max(5000).optional(),
    language: z.coerce.number().int().min(1).max(100).optional(),
    category: queryMultiValueSchema.optional(),
    muscle: queryMultiValueSchema.optional(),
    equipment: queryMultiValueSchema.optional(),
    q: z.string().trim().max(120).optional()
  })
  .passthrough();

export const wgerExerciseIdParamsSchema = z.object({
  id: z.coerce.number().int().min(1).max(1000000)
});

export const wgerExerciseDetailsQuerySchema = z
  .object({
    language: z.coerce.number().int().min(1).max(100).optional()
  })
  .passthrough();

export const mealDbSearchQuerySchema = z
  .object({
    query: z.string().trim().min(1).max(100).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(20).optional()
  })
  .passthrough()
  .refine((value) => Boolean(value.query || value.q), {
    message: "query or q is required",
    path: ["query"]
  });
