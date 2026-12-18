ALTER TABLE "menu_addons" DROP CONSTRAINT "menu_addons_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_categories" DROP CONSTRAINT "menu_categories_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_pairings" DROP CONSTRAINT "menu_pairings_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_products" DROP CONSTRAINT "menu_products_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_signatures" DROP CONSTRAINT "menu_signatures_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "menu_addons" ADD CONSTRAINT "menu_addons_client_id_menu_config_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."menu_config"("client_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_client_id_menu_config_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."menu_config"("client_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_pairings" ADD CONSTRAINT "menu_pairings_client_id_menu_config_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."menu_config"("client_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_client_id_menu_config_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."menu_config"("client_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_signatures" ADD CONSTRAINT "menu_signatures_client_id_menu_config_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."menu_config"("client_id") ON DELETE cascade ON UPDATE cascade;