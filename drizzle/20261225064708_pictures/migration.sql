CREATE TABLE "asset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"storage_key" text NOT NULL UNIQUE,
	"alt" varchar(200),
	"focus" text DEFAULT 'center' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_event_id_kind_unique" UNIQUE("event_id","kind"),
	CONSTRAINT "asset_kind_check" CHECK ("kind" in ('picture')),
	CONSTRAINT "asset_focus_check" CHECK ("focus" in ('top', 'center', 'bottom')),
	CONSTRAINT "asset_storage_key_check" CHECK ("storage_key" ~ '^[0-9a-f]{32}$')
);
--> statement-breakpoint
CREATE TABLE "file_deletion" (
	"file_name" text PRIMARY KEY,
	"not_before" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "asset" ADD CONSTRAINT "asset_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;