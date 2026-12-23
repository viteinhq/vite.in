CREATE TABLE "companion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"response_id" uuid NOT NULL,
	"name" varchar(80),
	"is_child" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"public_id" text NOT NULL UNIQUE,
	"title" varchar(120) NOT NULL,
	"description" varchar(4000),
	"theme" varchar(50) NOT NULL,
	"locale" varchar(35) NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"timezone" varchar(64) NOT NULL,
	"location_name" varchar(80),
	"address" varchar(500),
	"rsvp_deadline" timestamp with time zone,
	"silence_means" text DEFAULT 'open' NOT NULL,
	"max_companions" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"host_name" varchar(80) NOT NULL,
	"delete_after" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_status_check" CHECK ("status" in ('draft', 'published', 'cancelled')),
	CONSTRAINT "event_silence_means_check" CHECK ("silence_means" in ('open', 'no')),
	CONSTRAINT "event_ends_after_start_check" CHECK ("ends_at" >= "starts_at"),
	CONSTRAINT "event_max_duration_check" CHECK ("ends_at" - "starts_at" <= interval '30 days'),
	CONSTRAINT "event_max_companions_check" CHECK ("max_companions" between 0 and 10)
);
--> statement-breakpoint
CREATE TABLE "host_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"label" varchar(80),
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "response" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"guest_name" varchar(80) NOT NULL,
	"is_child" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"note" varchar(500),
	"edit_token_hash" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "response_status_check" CHECK ("status" in ('yes', 'no', 'maybe'))
);
--> statement-breakpoint
CREATE INDEX "companion_response_id_index" ON "companion" ("response_id");--> statement-breakpoint
CREATE INDEX "host_link_event_id_index" ON "host_link" ("event_id");--> statement-breakpoint
CREATE INDEX "response_event_id_index" ON "response" ("event_id");--> statement-breakpoint
ALTER TABLE "companion" ADD CONSTRAINT "companion_response_id_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "response"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "host_link" ADD CONSTRAINT "host_link_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;