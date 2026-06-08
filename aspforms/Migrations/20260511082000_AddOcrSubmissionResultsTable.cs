using FormsManagementApi.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    [DbContext(typeof(ApplicationDbContext))]
    [Migration("20260511082000_AddOcrSubmissionResultsTable")]
    public class AddOcrSubmissionResultsTable : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                CREATE TABLE IF NOT EXISTS public."OcrSubmissionResults" (
                    "Id" uuid NOT NULL,
                    "SubmissionId" uuid NOT NULL,
                    "AttachmentUrl" character varying(1000),
                    "OcrModel" character varying(100),
                    "Status" character varying(100),
                    "RawResultJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
                    "ExtractedTextPreview" character varying(5000),
                    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
                    CONSTRAINT "PK_OcrSubmissionResults" PRIMARY KEY ("Id"),
                    CONSTRAINT "FK_OcrSubmissionResults_FormSubmissions_SubmissionId"
                        FOREIGN KEY ("SubmissionId") REFERENCES public."FormSubmissions" ("Id") ON DELETE CASCADE
                );
                """);

            migrationBuilder.Sql("""
                CREATE INDEX IF NOT EXISTS "IX_OcrSubmissionResults_SubmissionId"
                ON public."OcrSubmissionResults" ("SubmissionId");
                """);

            migrationBuilder.Sql("""
                CREATE INDEX IF NOT EXISTS "IX_OcrSubmissionResults_CreatedAt"
                ON public."OcrSubmissionResults" ("CreatedAt");
                """);

            migrationBuilder.Sql("""
                CREATE INDEX IF NOT EXISTS "IX_OcrSubmissionResults_Status_CreatedAt"
                ON public."OcrSubmissionResults" ("Status", "CreatedAt");
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""DROP TABLE IF EXISTS public."OcrSubmissionResults";""");
        }
    }
}
