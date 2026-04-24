import { runEvals } from "../src/evals.js";
import { goldens } from "./golden.js";

runEvals(goldens).catch(err => {
  console.error(err);
  process.exit(1);
});
