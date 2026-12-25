-- However an asset is deleted, also together with its event, its files are on the list afterwards.
CREATE FUNCTION "queue_asset_files"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."kind" = 'picture' THEN
    INSERT INTO "file_deletion" ("file_name")
    VALUES (OLD."storage_key" || '-1600.webp'), (OLD."storage_key" || '-800.webp')
    ON CONFLICT ("file_name") DO UPDATE SET "not_before" = EXCLUDED."not_before";
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER "asset_files" AFTER DELETE ON "asset"
FOR EACH ROW EXECUTE FUNCTION "queue_asset_files"();
