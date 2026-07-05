CREATE TABLE "journal_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journal_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" text NOT NULL,
	"summary" text NOT NULL,
	"updated_by" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar(255) NOT NULL,
	"project" varchar(100) NOT NULL,
	"filename" varchar(200) NOT NULL,
	"path" varchar(500) NOT NULL,
	"title" varchar(500) NOT NULL,
	"summary" text NOT NULL,
	"content" text NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"creator" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"search_vector" "tsvector",
	"embedding" vector(1536)
);
--> statement-breakpoint
CREATE TABLE "oauth_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"client_data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(255) NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"code_challenge" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"state" text,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"resource" text,
	"user_email" varchar(255) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_pending_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"state_token" varchar(255) NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"code_challenge" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"state" text,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"resource" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" varchar(255) NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resource" text,
	"user_email" varchar(255) NOT NULL,
	"type" varchar(20) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "journal_versions" ADD CONSTRAINT "journal_versions_journal_id_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_version_lookup" ON "journal_versions" USING btree ("journal_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_path_active" ON "journals" USING btree ("path") WHERE deleted = false;--> statement-breakpoint
CREATE INDEX "user_project_updated" ON "journals" USING btree ("user_id","project","updated_at");--> statement-breakpoint
CREATE INDEX "tags_gin" ON "journals" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "search_vector_gin" ON "journals" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "deleted_filter" ON "journals" USING btree ("deleted");--> statement-breakpoint
CREATE UNIQUE INDEX "client_id_unique" ON "oauth_clients" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "code_unique" ON "oauth_codes" USING btree ("code");--> statement-breakpoint
CREATE INDEX "code_expires" ON "oauth_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "state_token_unique" ON "oauth_pending_authorizations" USING btree ("state_token");--> statement-breakpoint
CREATE INDEX "pending_auth_expires" ON "oauth_pending_authorizations" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "token_unique" ON "oauth_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "token_expires" ON "oauth_tokens" USING btree ("expires_at");