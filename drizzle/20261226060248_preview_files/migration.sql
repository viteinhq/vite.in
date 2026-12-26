-- The picture for chats has a single file. Replaces only the function: its trigger stays.
CREATE OR REPLACE FUNCTION "queue_asset_files"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."kind" = 'picture' THEN
    INSERT INTO "file_deletion" ("file_name")
    VALUES (OLD."storage_key" || '-1600.webp'), (OLD."storage_key" || '-800.webp')
    ON CONFLICT ("file_name") DO UPDATE SET "not_before" = EXCLUDED."not_before";
  ELSIF OLD."kind" = 'preview' THEN
    INSERT INTO "file_deletion" ("file_name")
    VALUES (OLD."storage_key" || '-1200.jpg')
    ON CONFLICT ("file_name") DO UPDATE SET "not_before" = EXCLUDED."not_before";
  END IF;
  RETURN NULL;
END $$;
