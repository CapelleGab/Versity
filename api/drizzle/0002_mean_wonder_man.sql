CREATE TYPE "public"."lock_status" AS ENUM('active', 'released', 'recovered', 'expired');--> statement-breakpoint
CREATE TABLE "locks" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"project_id" varchar(64) NOT NULL,
	"path" text NOT NULL,
	"owner_user_id" varchar(64) NOT NULL,
	"status" "lock_status" DEFAULT 'active' NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "locks" ADD CONSTRAINT "locks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locks" ADD CONSTRAINT "locks_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "locks_project_idx" ON "locks" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "locks_active_path_idx" ON "locks" USING btree ("project_id","path") WHERE "locks"."status" = 'active';