import { z } from "zod";

const optionalText = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url().optional(),
);

const serverEnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  AI_API_KEY: optionalText,
  AI_BASE_URL: optionalUrl,
  AI_MODEL: optionalText,
  AI_THINKING_MODE: z.enum(["auto", "disabled", "enabled"]).default("auto"),
  AI_FIXTURE_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  APP_ORIGIN: optionalUrl,
  SESSION_SIGNING_SECRET: optionalText,
  RATE_LIMIT_BACKEND: z.enum(["memory", "redis"]).default("memory"),
  RATE_LIMIT_STORE_URL: optionalUrl,
  RATE_LIMIT_STORE_TOKEN: optionalText,
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),
});

export type ServerEnvironment = z.infer<typeof serverEnvironmentSchema>;

export function readServerEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): ServerEnvironment {
  const parsed = serverEnvironmentSchema.safeParse(source);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment: ${issues}`);
  }

  return parsed.data;
}

export function assertProductionEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): ServerEnvironment {
  const environment = readServerEnvironment(source);

  if (environment.NODE_ENV !== "production") {
    return environment;
  }

  const failures: string[] = [];

  if (environment.AI_FIXTURE_MODE) {
    failures.push("AI_FIXTURE_MODE must be false in production");
  }

  if (!environment.AI_API_KEY) {
    failures.push("AI_API_KEY is required in production");
  }

  if (!environment.AI_MODEL) {
    failures.push("AI_MODEL is required in production");
  }

  if (!environment.APP_ORIGIN) {
    failures.push("APP_ORIGIN is required in production");
  }

  if (!environment.SESSION_SIGNING_SECRET || environment.SESSION_SIGNING_SECRET.length < 32) {
    failures.push("SESSION_SIGNING_SECRET must contain at least 32 characters in production");
  }

  if (environment.RATE_LIMIT_BACKEND !== "redis") {
    failures.push("RATE_LIMIT_BACKEND must be redis in production");
  }

  if (!environment.RATE_LIMIT_STORE_URL) {
    failures.push("RATE_LIMIT_STORE_URL is required when RATE_LIMIT_BACKEND is redis");
  }

  if (!environment.RATE_LIMIT_STORE_TOKEN) {
    failures.push("RATE_LIMIT_STORE_TOKEN is required when RATE_LIMIT_BACKEND is redis");
  }

  if (failures.length > 0) {
    throw new Error(`Production environment validation failed: ${failures.join("; ")}`);
  }

  return environment;
}
