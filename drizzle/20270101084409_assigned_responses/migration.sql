ALTER TABLE "response" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "not_on_list" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "household" ADD CONSTRAINT "household_event_id_id_unique" UNIQUE("event_id","id");--> statement-breakpoint
-- By hand: only the household goes when it is deleted, and the response stays with its event. Drizzle
-- cannot express the list of columns. It is the same for Drizzle, so it finds no difference later.
ALTER TABLE "response" ADD CONSTRAINT "response_event_id_household_id_household_event_id_id_fkey" FOREIGN KEY ("event_id","household_id") REFERENCES "household"("event_id","id") ON DELETE SET NULL ("household_id");--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_household_check" CHECK (not ("not_on_list" and "household_id" is not null));