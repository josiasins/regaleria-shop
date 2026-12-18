import {appendFile} from "node:fs/promises";
import {catalog,previous,digest} from "./publicCatalog.mjs";
const prior = await previous();
if (prior.complete && prior.commit === process.env.GITHUB_SHA && prior.fingerprint === digest(JSON.stringify(await catalog()))) {
  await appendFile(process.env.GITHUB_OUTPUT, "skip=true\n");
  console.log("Sin cambios en el catálogo público");
}
