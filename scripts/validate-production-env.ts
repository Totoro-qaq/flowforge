import { assertProductionEnvironment } from "../src/config/env.ts";

assertProductionEnvironment({
  ...process.env,
  NODE_ENV: "production",
});
