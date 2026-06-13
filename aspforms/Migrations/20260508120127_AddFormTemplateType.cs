using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FormsManagementApi.Migrations
{
    /// <inheritdoc />
    public partial class AddFormTemplateType : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "TemplateType",
                table: "Forms",
                type: "character varying(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "ImageUploadTemplate");

            migrationBuilder.CreateIndex(
                name: "IX_Forms_TemplateType",
                table: "Forms",
                column: "TemplateType");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Forms_TemplateType",
                table: "Forms");

            migrationBuilder.DropColumn(
                name: "TemplateType",
                table: "Forms");
        }
    }
}
