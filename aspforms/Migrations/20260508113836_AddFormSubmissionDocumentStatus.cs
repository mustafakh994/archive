using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    /// <inheritdoc />
    public partial class AddFormSubmissionDocumentStatus : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "DocumentStatus",
                table: "FormSubmissions",
                type: "character varying(64)",
                maxLength: 64,
                nullable: false,
                defaultValue: "Archived");

            migrationBuilder.CreateIndex(
                name: "IX_FormSubmissions_DocumentStatus",
                table: "FormSubmissions",
                column: "DocumentStatus");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_FormSubmissions_DocumentStatus",
                table: "FormSubmissions");

            migrationBuilder.DropColumn(
                name: "DocumentStatus",
                table: "FormSubmissions");
        }
    }
}
