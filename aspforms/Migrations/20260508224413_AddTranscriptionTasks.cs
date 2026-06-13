using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    /// <inheritdoc />
    public partial class AddTranscriptionTasks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TranscriptionTasks",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    DocumentId = table.Column<Guid>(type: "uuid", nullable: false),
                    UploadTemplateId = table.Column<Guid>(type: "uuid", nullable: false),
                    TranscriptionTemplateId = table.Column<Guid>(type: "uuid", nullable: false),
                    DataEntryUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Status = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false, defaultValue: "Pending"),
                    AssignedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    StartedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    SubmittedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TranscriptionTasks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TranscriptionTasks_FormSubmissions_DocumentId",
                        column: x => x.DocumentId,
                        principalTable: "FormSubmissions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_TranscriptionTasks_Forms_TranscriptionTemplateId",
                        column: x => x.TranscriptionTemplateId,
                        principalTable: "Forms",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_TranscriptionTasks_Forms_UploadTemplateId",
                        column: x => x.UploadTemplateId,
                        principalTable: "Forms",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_TranscriptionTasks_Users_DataEntryUserId",
                        column: x => x.DataEntryUserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TranscriptionTasks_DataEntryUserId",
                table: "TranscriptionTasks",
                column: "DataEntryUserId");

            migrationBuilder.CreateIndex(
                name: "IX_TranscriptionTasks_DocumentId",
                table: "TranscriptionTasks",
                column: "DocumentId");

            migrationBuilder.CreateIndex(
                name: "IX_TranscriptionTasks_Status",
                table: "TranscriptionTasks",
                column: "Status");

            migrationBuilder.CreateIndex(
                name: "IX_TranscriptionTasks_TranscriptionTemplateId",
                table: "TranscriptionTasks",
                column: "TranscriptionTemplateId");

            migrationBuilder.CreateIndex(
                name: "IX_TranscriptionTasks_UploadTemplateId",
                table: "TranscriptionTasks",
                column: "UploadTemplateId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TranscriptionTasks");
        }
    }
}
