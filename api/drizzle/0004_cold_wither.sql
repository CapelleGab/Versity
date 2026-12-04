CREATE TYPE "public"."lock_event_type" AS ENUM('acquired', 'heartbeat', 'released', 'recovered', 'expired');--> statement-breakpoint
CREATE TABLE "lock_events" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"lock_id" varchar(64) NOT NULL,
	"project_id" varchar(64) NOT NULL,
	"actor_user_id" varchar(64),
	"type" "lock_event_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lock_events" ADD CONSTRAINT "lock_events_lock_id_locks_id_fk" FOREIGN KEY ("lock_id") REFERENCES "public"."locks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lock_events" ADD CONSTRAINT "lock_events_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lock_events" ADD CONSTRAINT "lock_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lock_events_lock_idx" ON "lock_events" USING btree ("lock_id","created_at");