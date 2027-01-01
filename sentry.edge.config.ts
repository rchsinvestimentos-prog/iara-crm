// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { SEM_DADO_DE_PACIENTE } from "@/lib/sentry-limpo";

Sentry.init({
  dsn: "https://c8e39cd9c9a092cdf6914471112f5cdd@o4511050453680128.ingest.us.sentry.io/4511050468884480",

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  // Só sai o tipo do erro, o arquivo e a linha. O porquê e a lista estão em lib/sentry-limpo.ts.
  ...SEM_DADO_DE_PACIENTE,
});
