using FormsManagementApi.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    [DbContext(typeof(ApplicationDbContext))]
    [Migration("20260509071000_EnsureAuditLogsTable")]
    public partial class EnsureAuditLogsTable : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                """
                DO $$
                BEGIN
                  IF NOT EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'public' AND table_name = 'AuditLogs'
                  ) THEN
                    CREATE TABLE public."AuditLogs" (
                      "Id" uuid NOT NULL,
                      "DepartmentId" uuid NOT NULL,
                      "UserId" uuid,
                      "Action" character varying(100) NOT NULL,
                      "ResourceType" character varying(100),
                      "ResourceId" uuid,
                      "Details" jsonb,
                      "IpAddress" inet,
                      "UserAgent" character varying(1000),
                      "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
                      CONSTRAINT "PK_AuditLogs" PRIMARY KEY ("Id"),
                      CONSTRAINT "FK_AuditLogs_Departments_DepartmentId" FOREIGN KEY ("DepartmentId") REFERENCES public."Departments"("Id") ON DELETE CASCADE,
                      CONSTRAINT "FK_AuditLogs_Users_UserId" FOREIGN KEY ("UserId") REFERENCES public."Users"("Id") ON DELETE SET NULL
                    );
                  END IF;

                  CREATE INDEX IF NOT EXISTS "IX_AuditLogs_DepartmentId" ON public."AuditLogs" ("DepartmentId");
                  CREATE INDEX IF NOT EXISTS "IX_AuditLogs_UserId" ON public."AuditLogs" ("UserId");
                END $$;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Intentionally left empty. AuditLogs is part of the initial schema; this migration only
            // repairs databases where the migration history and physical schema drifted apart.
        }
    }
}
