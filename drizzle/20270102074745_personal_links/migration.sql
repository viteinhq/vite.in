CREATE TABLE "guest_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"household_id" uuid,
	"response_id" uuid,
	"token_hash" text NOT NULL UNIQUE,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_link_target_check" CHECK (("household_id" is null) <> ("response_id" is null))
);
--> statement-breakpoint
ALTER TABLE "companion" ADD COLUMN "invitee_id" uuid;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "open_replies" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "via_household_id" uuid;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "invitee_id" uuid;--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_via_household_id_key" UNIQUE("via_household_id");--> statement-breakpoint
CREATE INDEX "companion_invitee_id_index" ON "companion" ("invitee_id");--> statement-breakpoint
CREATE INDEX "guest_link_event_id_index" ON "guest_link" ("event_id");--> statement-breakpoint
CREATE INDEX "guest_link_household_id_index" ON "guest_link" ("household_id");--> statement-breakpoint
CREATE INDEX "guest_link_response_id_index" ON "guest_link" ("response_id");--> statement-breakpoint
CREATE INDEX "response_invitee_id_index" ON "response" ("invitee_id");--> statement-breakpoint
ALTER TABLE "companion" ADD CONSTRAINT "companion_invitee_id_invitee_id_fkey" FOREIGN KEY ("invitee_id") REFERENCES "invitee"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "guest_link" ADD CONSTRAINT "guest_link_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "guest_link" ADD CONSTRAINT "guest_link_event_id_household_id_household_event_id_id_fkey" FOREIGN KEY ("event_id","household_id") REFERENCES "household"("event_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "guest_link" ADD CONSTRAINT "guest_link_event_id_response_id_response_event_id_id_fkey" FOREIGN KEY ("event_id","response_id") REFERENCES "response"("event_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_invitee_id_invitee_id_fkey" FOREIGN KEY ("invitee_id") REFERENCES "invitee"("id") ON DELETE SET NULL;--> statement-breakpoint
-- By hand: only this column becomes empty when the household is deleted, and the response stays with
-- its event. See the migration `assigned_responses`.
ALTER TABLE "response" ADD CONSTRAINT "response_event_id_via_household_id_household_event_id_id_fkey" FOREIGN KEY ("event_id","via_household_id") REFERENCES "household"("event_id","id") ON DELETE SET NULL ("via_household_id");--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_via_household_check" CHECK ("via_household_id" is null or (not "not_on_list" and coalesce("household_id", "via_household_id") = "via_household_id"));