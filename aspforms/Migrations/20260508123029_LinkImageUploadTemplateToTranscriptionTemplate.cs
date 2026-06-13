using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    /// <inheritdoc />
    public partial class LinkImageUploadTemplateToTranscriptionTemplate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "LinkedTranscriptionTemplateId",
                table: "Forms",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Forms_LinkedTranscriptionTemplateId",
                table: "Forms",
                column: "LinkedTranscriptionTemplateId");

            migrationBuilder.AddForeignKey(
                name: "FK_Forms_Forms_LinkedTranscriptionTemplateId",
                table: "Forms",
                column: "LinkedTranscriptionTemplateId",
                principalTable: "Forms",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Forms_Forms_LinkedTranscriptionTemplateId",
                table: "Forms");

            migrationBuilder.DropIndex(
                name: "IX_Forms_LinkedTranscriptionTemplateId",
                table: "Forms");

            migrationBuilder.DropColumn(
                name: "LinkedTranscriptionTemplateId",
                table: "Forms");
        }
    }
}
