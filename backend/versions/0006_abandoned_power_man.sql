ALTER TABLE "clients" RENAME COLUMN "slug" TO "id";--> statement-breakpoint
ALTER TABLE "admin_users" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "admin_users" DROP CONSTRAINT "admin_users_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_addons" DROP CONSTRAINT "menu_addons_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_categories" DROP CONSTRAINT "menu_categories_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_config" DROP CONSTRAINT "menu_config_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_pairings" DROP CONSTRAINT "menu_pairings_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_products" DROP CONSTRAINT "menu_products_client_slug_clients_slug_fk";
--> statement-breakpoint
ALTER TABLE "menu_signatures" DROP CONSTRAINT "menu_signatures_client_slug_clients_slug_fk";
--> statement-breakpoint
DROP INDEX "ix_admin_users_username_active";--> statement-breakpoint
DROP INDEX "ix_admin_users_single_master_active";--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_addons" ADD CONSTRAINT "menu_addons_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_config" ADD CONSTRAINT "menu_config_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_pairings" ADD CONSTRAINT "menu_pairings_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_signatures" ADD CONSTRAINT "menu_signatures_client_slug_clients_id_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admin_users_single_admin_active_per_client" ON "admin_users" USING btree ("client_id","username") WHERE "admin_users"."deleted_at" IS NULL AND "admin_users"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admin_users_single_master_active" ON "admin_users" USING btree ((1)) WHERE "admin_users"."deleted_at" IS NULL AND "admin_users"."client_id" IS NULL;