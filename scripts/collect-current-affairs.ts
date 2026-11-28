import "dotenv/config";
import { sql } from "../db.ts";
import { collectCurrentAffairs, ensureCurrentAffairsTable } from "../current-affairs-store.ts";

try {
  await ensureCurrentAffairsTable();
  const count = await collectCurrentAffairs();
  console.log(`Saved or refreshed ${count} UPSC current affairs stories.`);
} catch (error) {
  console.error("Current affairs collection failed.", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
