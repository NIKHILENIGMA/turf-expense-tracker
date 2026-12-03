CREATE TYPE "public"."payment_allocation_kind" AS ENUM('SHARE', 'CREDIT');--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"session_share_id" uuid,
	"beneficiary_player_id" uuid NOT NULL,
	"allocated_paise" integer NOT NULL,
	"kind" "payment_allocation_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_allocated_paise_positive_check" CHECK ("payment_allocations"."allocated_paise" > 0),
	CONSTRAINT "payment_allocations_kind_share_check" CHECK (("payment_allocations"."kind" = 'SHARE' AND "payment_allocations"."session_share_id" IS NOT NULL) OR ("payment_allocations"."kind" = 'CREDIT' AND "payment_allocations"."session_share_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_session_share_id_session_shares_id_fk" FOREIGN KEY ("session_share_id") REFERENCES "public"."session_shares"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_beneficiary_player_id_players_id_fk" FOREIGN KEY ("beneficiary_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_allocations_payment_id_idx" ON "payment_allocations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_session_share_id_idx" ON "payment_allocations" USING btree ("session_share_id");