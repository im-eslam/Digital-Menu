ALTER TABLE "menu_addons" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_categories" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_config" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_pairings" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_products" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_signatures" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "menu_addons" DROP CONSTRAINT "menu_addons_client_slug_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_categories" DROP CONSTRAINT "menu_categories_client_slug_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_config" DROP CONSTRAINT "menu_config_client_slug_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_pairings" DROP CONSTRAINT "menu_pairings_client_slug_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_products" DROP CONSTRAINT "menu_products_client_slug_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_signatures" DROP CONSTRAINT "menu_signatures_client_slug_clients_id_fk";
--> statement-breakpoint
DROP INDEX "ix_menu_addons_client";--> statement-breakpoint
DROP INDEX "ix_menu_categories_client";--> statement-breakpoint
DROP INDEX "ix_menu_pairings_client";--> statement-breakpoint
DROP INDEX "ix_menu_products_client";--> statement-breakpoint
DROP INDEX "ix_menu_signatures_client";--> statement-breakpoint
ALTER TABLE "menu_addons" ADD CONSTRAINT "menu_addons_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_config" ADD CONSTRAINT "menu_config_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_pairings" ADD CONSTRAINT "menu_pairings_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_signatures" ADD CONSTRAINT "menu_signatures_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "ix_menu_addons_client" ON "menu_addons" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "ix_menu_categories_client" ON "menu_categories" USING btree ("client_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_pairings_client" ON "menu_pairings" USING btree ("client_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_products_client" ON "menu_products" USING btree ("client_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_signatures_client" ON "menu_signatures" USING btree ("client_id","sort_order");
