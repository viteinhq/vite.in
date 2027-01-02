CREATE TABLE "household" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entry_key" uuid,
	"entry_line" integer,
	CONSTRAINT "household_event_id_entry_key_entry_line_unique" UNIQUE("event_id","entry_key","entry_line"),
	CONSTRAINT "household_position_check" CHECK ("position" >= 1),
	CONSTRAINT "household_entry_check" CHECK (("entry_key" is null) = ("entry_line" is null) and "entry_line" >= 1)
);
--> statement-breakpoint
CREATE TABLE "invitee" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"household_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"is_child" boolean DEFAULT false NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "invitee_household_id_position_unique" UNIQUE("household_id","position"),
	CONSTRAINT "invitee_position_check" CHECK ("position" between 1 and 10)
);
--> statement-breakpoint
CREATE INDEX "household_event_id_index" ON "household" ("event_id");--> statement-breakpoint
ALTER TABLE "household" ADD CONSTRAINT "household_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invitee" ADD CONSTRAINT "invitee_household_id_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "household"("id") ON DELETE CASCADE;