ALTER TABLE "menu_addons" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_categories" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_config" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_pairings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_products" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_signatures" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pairing_items" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "price_options" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_addons" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_related" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "menu_addons" CASCADE;--> statement-breakpoint
DROP TABLE "menu_categories" CASCADE;--> statement-breakpoint
DROP TABLE "menu_config" CASCADE;--> statement-breakpoint
DROP TABLE "menu_pairings" CASCADE;--> statement-breakpoint
DROP TABLE "menu_products" CASCADE;--> statement-breakpoint
DROP TABLE "menu_signatures" CASCADE;--> statement-breakpoint
DROP TABLE "pairing_items" CASCADE;--> statement-breakpoint
DROP TABLE "price_options" CASCADE;--> statement-breakpoint
DROP TABLE "product_addons" CASCADE;--> statement-breakpoint
DROP TABLE "product_related" CASCADE;--> statement-breakpoint
DROP INDEX "ix_admins_single_per_client";--> statement-breakpoint
DROP INDEX "ix_admins_single_master";--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "is_master" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "admins" SET "is_master" = true WHERE "client_id" IS NULL;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "permissions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admins_username_per_client" ON "admins" USING btree ("client_id","username") WHERE "admins"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admins_single_master" ON "admins" USING btree ((1)) WHERE "admins"."is_master";--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "ck_admins_master_matches_client" CHECK ("admins"."is_master" = ("admins"."client_id" IS NULL));--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "ck_admins_permissions_shape" CHECK ("admins"."is_master" OR "admins"."permissions" BETWEEN 0 AND 7);