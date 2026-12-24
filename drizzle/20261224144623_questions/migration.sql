CREATE TABLE "answer" (
	"event_id" uuid NOT NULL,
	"response_id" uuid,
	"question_id" uuid,
	"value" varchar(500) NOT NULL,
	CONSTRAINT "answer_pkey" PRIMARY KEY("response_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "question" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"label" varchar(200) NOT NULL,
	"type" text NOT NULL,
	"options" varchar(80)[],
	"required" boolean DEFAULT false NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "question_event_id_id_unique" UNIQUE("event_id","id"),
	CONSTRAINT "question_type_check" CHECK ("type" in ('text', 'choice', 'yes_no', 'diet')),
	CONSTRAINT "question_position_check" CHECK ("position" between 1 and 5),
	CONSTRAINT "question_options_check" CHECK (case when "type" = 'choice'
        then coalesce(cardinality("options") between 2 and 8, false)
        else "options" is null end),
	CONSTRAINT "question_diet_optional_check" CHECK ("type" <> 'diet' or not "required")
);
--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "rsvp_date" date;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "allow_maybe" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "responses_closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "guest_status_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_event_id_id_unique" UNIQUE("event_id","id");--> statement-breakpoint
CREATE INDEX "answer_question_id_index" ON "answer" ("question_id");--> statement-breakpoint
ALTER TABLE "answer" ADD CONSTRAINT "answer_event_id_response_id_response_event_id_id_fkey" FOREIGN KEY ("event_id","response_id") REFERENCES "response"("event_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "answer" ADD CONSTRAINT "answer_event_id_question_id_question_event_id_id_fkey" FOREIGN KEY ("event_id","question_id") REFERENCES "question"("event_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "question" ADD CONSTRAINT "question_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;