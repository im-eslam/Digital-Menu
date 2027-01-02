CREATE TABLE "menu_addons" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "menu_addons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"client_slug" varchar(50) NOT NULL,
	"name_en" varchar(120) NOT NULL,
	"name_ar" varchar(120) NOT NULL,
	"price" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_categories" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "menu_categories_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"client_slug" varchar(50) NOT NULL,
	"name_en" varchar(120) NOT NULL,
	"name_ar" varchar(120) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_config" (
	"client_slug" varchar(50) PRIMARY KEY NOT NULL,
	"currency" varchar(10) NOT NULL,
	"popup_enabled" boolean DEFAULT false NOT NULL,
	"popup_image" varchar(255),
	"popup_delay_seconds" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_pairings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "menu_pairings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"client_slug" varchar(50) NOT NULL,
	"price" integer NOT NULL,
	"discount" integer DEFAULT 0 NOT NULL,
	"final" integer GENERATED ALWAYS AS (price - discount) STORED NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ck_menu_pairings_discount_valid" CHECK ("menu_pairings"."discount" <= "menu_pairings"."price")
);
--> statement-breakpoint
CREATE TABLE "menu_products" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "menu_products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"client_slug" varchar(50) NOT NULL,
	"category_id" integer NOT NULL,
	"name_en" varchar(120) NOT NULL,
	"name_ar" varchar(120) NOT NULL,
	"description_en" text DEFAULT '' NOT NULL,
	"description_ar" text DEFAULT '' NOT NULL,
	"image" varchar(255) NOT NULL,
	"availability" varchar(20) DEFAULT 'in_stock' NOT NULL,
	"badge" varchar(20),
	"pricing_type" varchar(20) DEFAULT 'single' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ck_menu_products_availability" CHECK ("menu_products"."availability" IN ('in_stock', 'out_of_stock')),
	CONSTRAINT "ck_menu_products_pricing_type" CHECK ("menu_products"."pricing_type" IN ('single', 'multiple')),
	CONSTRAINT "ck_menu_products_badge" CHECK ("menu_products"."badge" IN ('new', 'top'))
);
--> statement-breakpoint
CREATE TABLE "menu_signatures" (
	"client_slug" varchar(50) NOT NULL,
	"product_id" integer PRIMARY KEY NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pairing_items" (
	"pairing_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "pairing_items_pairing_id_product_id_pk" PRIMARY KEY("pairing_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "price_options" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "price_options_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"product_id" integer NOT NULL,
	"name_en" varchar(60),
	"name_ar" varchar(60),
	"price" integer NOT NULL,
	"discount" integer DEFAULT 0 NOT NULL,
	"final" integer GENERATED ALWAYS AS (price - discount) STORED NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ck_price_options_discount_valid" CHECK ("price_options"."discount" <= "price_options"."price")
);
--> statement-breakpoint
CREATE TABLE "product_addons" (
	"product_id" integer NOT NULL,
	"addon_id" integer NOT NULL,
	"is_barista_way" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_addons_product_id_addon_id_pk" PRIMARY KEY("product_id","addon_id")
);
--> statement-breakpoint
CREATE TABLE "product_related" (
	"product_id" integer NOT NULL,
	"related_product_id" integer NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_related_product_id_related_product_id_pk" PRIMARY KEY("product_id","related_product_id")
);
--> statement-breakpoint
ALTER TABLE "menu_addons" ADD CONSTRAINT "menu_addons_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_config" ADD CONSTRAINT "menu_config_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_pairings" ADD CONSTRAINT "menu_pairings_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_category_id_menu_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."menu_categories"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_signatures" ADD CONSTRAINT "menu_signatures_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "menu_signatures" ADD CONSTRAINT "menu_signatures_product_id_menu_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "pairing_items" ADD CONSTRAINT "pairing_items_pairing_id_menu_pairings_id_fk" FOREIGN KEY ("pairing_id") REFERENCES "public"."menu_pairings"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "pairing_items" ADD CONSTRAINT "pairing_items_product_id_menu_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "price_options" ADD CONSTRAINT "price_options_product_id_menu_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "product_addons" ADD CONSTRAINT "product_addons_product_id_menu_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "product_addons" ADD CONSTRAINT "product_addons_addon_id_menu_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."menu_addons"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "product_related" ADD CONSTRAINT "product_related_product_id_menu_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "product_related" ADD CONSTRAINT "product_related_related_product_id_menu_products_id_fk" FOREIGN KEY ("related_product_id") REFERENCES "public"."menu_products"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "ix_menu_categories_client" ON "menu_categories" USING btree ("client_slug","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_pairings_client" ON "menu_pairings" USING btree ("client_slug","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_products_category" ON "menu_products" USING btree ("category_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menu_signatures_client" ON "menu_signatures" USING btree ("client_slug","sort_order");--> statement-breakpoint
CREATE INDEX "ix_price_options_product" ON "price_options" USING btree ("product_id","sort_order");