CREATE TYPE "public"."expense_category" AS ENUM('TURF', 'WATER', 'BALL', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."player_tier" AS ENUM('FULL', 'STUDENT', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."share_status" AS ENUM('UNPAID', 'PARTIAL', 'PENDING_VERIFICATION', 'SETTLED');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('DRAFT', 'PUBLISHED', 'SETTLED');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expense_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"category" "expense_category" NOT NULL,
	"label" text NOT NULL,
	"unit_cost_paise" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_items_unit_cost_positive_check" CHECK ("expense_items"."unit_cost_paise" > 0),
	CONSTRAINT "expense_items_quantity_range_check" CHECK ("expense_items"."quantity" BETWEEN 1 AND 999)
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" text NOT NULL,
	"public_slug" text NOT NULL,
	"default_student_weight_bp" integer DEFAULT 5000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "groups_public_slug_unique" UNIQUE("public_slug"),
	CONSTRAINT "groups_default_student_weight_bp_check" CHECK ("groups"."default_student_weight_bp" BETWEEN 3000 AND 7000)
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"default_tier" "player_tier" DEFAULT 'FULL' NOT NULL,
	"default_custom_paise" integer,
	"is_organizer" boolean DEFAULT false NOT NULL,
	"is_guest" boolean DEFAULT false NOT NULL,
	"brought_by_player_id" uuid,
	"credit_balance_paise" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "players_credit_balance_non_negative_check" CHECK ("players"."credit_balance_paise" >= 0),
	CONSTRAINT "players_custom_tier_paise_check" CHECK (("players"."default_tier" <> 'CUSTOM' AND "players"."default_custom_paise" IS NULL) OR ("players"."default_tier" = 'CUSTOM' AND "players"."default_custom_paise" > 0))
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "session_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"tier" "player_tier" DEFAULT 'FULL' NOT NULL,
	"weight_bp" integer DEFAULT 10000 NOT NULL,
	"custom_paise" integer,
	"share_paise" integer DEFAULT 0 NOT NULL,
	"credit_applied_paise" integer DEFAULT 0 NOT NULL,
	"paid_paise" integer DEFAULT 0 NOT NULL,
	"status" "share_status" DEFAULT 'UNPAID' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "session_shares_weight_bp_check" CHECK ("session_shares"."weight_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "session_shares_share_paise_non_negative_check" CHECK ("session_shares"."share_paise" >= 0),
	CONSTRAINT "session_shares_credit_applied_non_negative_check" CHECK ("session_shares"."credit_applied_paise" >= 0),
	CONSTRAINT "session_shares_paid_paise_non_negative_check" CHECK ("session_shares"."paid_paise" >= 0),
	CONSTRAINT "session_shares_custom_paise_check" CHECK (("session_shares"."tier" <> 'CUSTOM' AND "session_shares"."custom_paise" IS NULL) OR ("session_shares"."tier" = 'CUSTOM' AND "session_shares"."custom_paise" > 0))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"title" text NOT NULL,
	"session_date" date NOT NULL,
	"start_time" time NOT NULL,
	"duration_min" integer DEFAULT 120 NOT NULL,
	"student_weight_bp" integer DEFAULT 5000 NOT NULL,
	"status" "session_status" DEFAULT 'DRAFT' NOT NULL,
	"public_slug" text,
	"total_paise" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	CONSTRAINT "sessions_public_slug_unique" UNIQUE("public_slug"),
	CONSTRAINT "sessions_duration_min_check" CHECK ("sessions"."duration_min" BETWEEN 30 AND 480),
	CONSTRAINT "sessions_student_weight_bp_check" CHECK ("sessions"."student_weight_bp" BETWEEN 3000 AND 7000),
	CONSTRAINT "sessions_total_paise_non_negative_check" CHECK ("sessions"."total_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"upi_vpa" text,
	"upi_payee_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_upi_vpa_format_check" CHECK ("user"."upi_vpa" IS NULL OR "user"."upi_vpa" ~ '^[\w.\-]{2,256}@[a-zA-Z]{2,64}$')
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_brought_by_player_id_players_id_fk" FOREIGN KEY ("brought_by_player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_shares" ADD CONSTRAINT "session_shares_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_shares" ADD CONSTRAINT "session_shares_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "expense_items_session_id_idx" ON "expense_items" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "groups_owner_user_id_idx" ON "groups" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "players_group_guest_name_idx" ON "players" USING btree ("group_id","is_guest","name");--> statement-breakpoint
CREATE UNIQUE INDEX "players_one_organizer_per_group_uidx" ON "players" USING btree ("group_id") WHERE "players"."is_organizer" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "players_active_phone_per_group_uidx" ON "players" USING btree ("group_id","phone") WHERE "players"."phone" IS NOT NULL AND "players"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "session_shares_session_player_uidx" ON "session_shares" USING btree ("session_id","player_id");--> statement-breakpoint
CREATE INDEX "session_shares_player_status_created_idx" ON "session_shares" USING btree ("player_id","status","created_at");--> statement-breakpoint
CREATE INDEX "sessions_group_date_desc_idx" ON "sessions" USING btree ("group_id","session_date" desc);--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");