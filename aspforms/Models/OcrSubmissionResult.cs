using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace FormsManagementApi.Models;

public class OcrSubmissionResult
{
    [Key]
    public Guid Id { get; set; } = Guid.NewGuid();

    [Required]
    public Guid SubmissionId { get; set; }

    [MaxLength(1000)]
    public string? AttachmentUrl { get; set; }

    [MaxLength(100)]
    public string? OcrModel { get; set; }

    [MaxLength(100)]
    public string? Status { get; set; } = "completed";

    [Column(TypeName = "jsonb")]
    public string RawResultJson { get; set; } = "{}";

    [MaxLength(5000)]
    public string? ExtractedTextPreview { get; set; }

    [Required]
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    [ForeignKey(nameof(SubmissionId))]
    public virtual FormSubmission Submission { get; set; } = null!;
}
