import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // `prisma generate` still loads this config in Prisma 7, even though it
    // does not need a live datasource URL. Avoid hard-failing installs before
    // `.env` exists; database commands will still fail later with an invalid or
    // missing URL if DATABASE_URL is not configured.
    url: process.env.DATABASE_URL ?? "",
  },
});
