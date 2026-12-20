-- Additive performance indexes matching prisma/schema.prisma
-- Safe to run multiple times (IF NOT EXISTS / IF EXISTS)

CREATE INDEX IF NOT EXISTS "users_banned_at_idx" ON "users"("banned_at");
CREATE INDEX IF NOT EXISTS "users_is_banned_all_properties_idx" ON "users"("is_banned_all_properties");
CREATE INDEX IF NOT EXISTS "room_has_pets_pet_id_idx" ON "room_has_pets"("pet_id");
CREATE INDEX IF NOT EXISTS "properties_has_facilities_facility_id_idx" ON "properties_has_facilities"("facility_id");
CREATE INDEX IF NOT EXISTS "booking_pet_profiles_pet_profile_id_idx" ON "booking_pet_profiles"("pet_profile_id");
CREATE INDEX IF NOT EXISTS "chat_messages_room_id_created_at_idx" ON "chat_messages"("room_id", "created_at");
CREATE INDEX IF NOT EXISTS "chat_messages_room_id_read_at_idx" ON "chat_messages"("room_id", "read_at");
CREATE INDEX IF NOT EXISTS "action_logs_model_name_record_id_idx" ON "action_logs"("model_name", "record_id");
CREATE INDEX IF NOT EXISTS "favorite_properties_property_id_idx" ON "favorite_properties"("property_id");
CREATE INDEX IF NOT EXISTS "notifications_user_id_deleted_at_created_at_idx" ON "notifications"("user_id", "deleted_at", "created_at");
CREATE INDEX IF NOT EXISTS "notifications_reference_table_reference_id_idx" ON "notifications"("reference_table", "reference_id");
CREATE INDEX IF NOT EXISTS "user_behaviors_user_id_reference_table_behavior_category_id_created_at_idx" ON "user_behaviors"("user_id", "reference_table", "behavior_category_id", "created_at");
CREATE INDEX IF NOT EXISTS "user_behaviors_reference_table_created_at_idx" ON "user_behaviors"("reference_table", "created_at");

-- Drop redundant non-unique index already covered by UNIQUE(room_category_id, date)
DROP INDEX IF EXISTS "room_category_calendars_room_category_id_date_idx";
