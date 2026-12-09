CREATE TABLE "transcription_models" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transcription_models_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"connection_id" integer NOT NULL,
	"model_id" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "transcription_models" ADD CONSTRAINT "transcription_models_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcription_models" ADD CONSTRAINT "transcription_models_connection_id_provider_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."provider_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transcription_models_user_conn_model_unique" ON "transcription_models" USING btree ("user_id","connection_id","model_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transcription_models_one_default_per_user" ON "transcription_models" USING btree ("user_id") WHERE "transcription_models"."is_default";--> statement-breakpoint
CREATE INDEX "transcription_models_connection_id_idx" ON "transcription_models" USING btree ("connection_id");