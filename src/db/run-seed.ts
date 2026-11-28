import { getDb, seedDatabaseIfEmpty } from "./index";

const db = getDb();
seedDatabaseIfEmpty(db);
console.log("Database verified and seeded successfully.");
