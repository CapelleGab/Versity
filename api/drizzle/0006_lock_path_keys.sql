DROP INDEX "locks_active_path_idx";--> statement-breakpoint
ALTER TABLE "locks" ADD COLUMN "path_key" text;--> statement-breakpoint
UPDATE "locks" SET "path_key" = lower(replace("path", '\', '/'));--> statement-breakpoint
ALTER TABLE "locks" ALTER COLUMN "path_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "locks" ADD COLUMN "last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "locks" SET "status" = 'released', "released_at" = now()
  WHERE "status" = 'active' AND "id" NOT IN (
    SELECT DISTINCT ON ("project_id", lower(replace("path", '\', '/'))) "id" FROM "locks"
    WHERE "status" = 'active' ORDER BY "project_id", lower(replace("path", '\', '/')), "acquired_at"
  );--> statement-breakpoint
CREATE INDEX "lock_events_project_idx" ON "lock_events" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "locks_active_path_idx" ON "locks" USING btree ("project_id","path_key") WHERE "locks"."status" = 'active';