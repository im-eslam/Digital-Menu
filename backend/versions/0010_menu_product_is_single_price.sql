ALTER TABLE "menu_products" ADD COLUMN "is_single_price" boolean DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE "menu_products" SET "is_single_price" = ("pricing_type" = 'single');--> statement-breakpoint
ALTER TABLE "menu_products" DROP CONSTRAINT "ck_menu_products_pricing_type";--> statement-breakpoint
ALTER TABLE "menu_products" DROP COLUMN "pricing_type";
