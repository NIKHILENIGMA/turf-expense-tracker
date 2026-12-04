CREATE TYPE "public"."credit_transaction_reason" AS ENUM('SURPLUS', 'APPLIED', 'REVERSAL', 'RECALC');--> statement-breakpoint
CREATE TABLE "credit_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"delta_paise" integer NOT NULL,
	"reason" "credit_transaction_reason" NOT NULL,
	"payment_id" uuid,
	"session_share_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_transactions_delta_non_zero_check" CHECK ("credit_transactions"."delta_paise" <> 0),
	CONSTRAINT "credit_transactions_reason_consistency_check" CHECK (("credit_transactions"."reason" = 'SURPLUS' AND "credit_transactions"."delta_paise" > 0 AND "credit_transactions"."payment_id" IS NOT NULL) OR ("credit_transactions"."reason" = 'APPLIED' AND "credit_transactions"."delta_paise" < 0 AND "credit_transactions"."session_share_id" IS NOT NULL) OR ("credit_transactions"."reason" = 'REVERSAL' AND "credit_transactions"."payment_id" IS NOT NULL) OR ("credit_transactions"."reason" = 'RECALC'))
);
--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_session_share_id_session_shares_id_fk" FOREIGN KEY ("session_share_id") REFERENCES "public"."session_shares"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_transactions_player_created_idx" ON "credit_transactions" USING btree ("player_id","created_at");