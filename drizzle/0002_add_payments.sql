CREATE TYPE "public"."payment_mode" AS ENUM('UPI', 'CASH');--> statement-breakpoint
CREATE TYPE "public"."payment_source" AS ENUM('CLAIM', 'ORGANIZER', 'REVERSAL');--> statement-breakpoint
CREATE TYPE "public"."payment_verification_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'REVERSED');--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"payer_player_id" uuid NOT NULL,
	"claim_share_id" uuid,
	"amount_paise" integer NOT NULL,
	"mode" "payment_mode" NOT NULL,
	"source" "payment_source" NOT NULL,
	"verification_status" "payment_verification_status" NOT NULL,
	"claimed_at" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"rejected_reason" text,
	"note" text,
	"idempotency_key" text,
	"reverses_payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_paise_positive_check" CHECK ("payments"."amount_paise" > 0),
	CONSTRAINT "payments_reverses_payment_id_check" CHECK (("payments"."source" = 'REVERSAL' AND "payments"."reverses_payment_id" IS NOT NULL) OR ("payments"."source" <> 'REVERSAL' AND "payments"."reverses_payment_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_payer_player_id_players_id_fk" FOREIGN KEY ("payer_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_claim_share_id_session_shares_id_fk" FOREIGN KEY ("claim_share_id") REFERENCES "public"."session_shares"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_reverses_payment_id_payments_id_fk" FOREIGN KEY ("reverses_payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_group_status_created_idx" ON "payments" USING btree ("group_id","verification_status","created_at");--> statement-breakpoint
CREATE INDEX "payments_payer_received_desc_idx" ON "payments" USING btree ("payer_player_id","received_at" desc);--> statement-breakpoint
CREATE UNIQUE INDEX "payments_pending_claim_share_uidx" ON "payments" USING btree ("claim_share_id") WHERE "payments"."verification_status" = 'PENDING' AND "payments"."claim_share_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_idempotency_key_uidx" ON "payments" USING btree ("idempotency_key") WHERE "payments"."idempotency_key" IS NOT NULL;