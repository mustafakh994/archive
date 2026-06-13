using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace FormsManagementApi.Models;

/// <summary>
/// Work item for transcribing a document (upload submission) using a linked transcription template.
/// </summary>
public class TranscriptionTask
{
    [Key]
    public Guid Id { get; set; } = Guid.NewGuid();

    /// <summary>Uploaded document (form submission).</summary>
    [Required]
    public Guid DocumentId { get; set; }

    /// <summary>Image upload template (form) the document was created from.</summary>
    [Required]
    public Guid UploadTemplateId { get; set; }

    /// <summary>Transcription template (form) defining fields to capture.</summary>
    [Required]
    public Guid TranscriptionTemplateId { get; set; }

    [Required]
    public Guid DataEntryUserId { get; set; }

    [Required]
    public TranscriptionTaskStatus Status { get; set; } = TranscriptionTaskStatus.Pending;

    public DateTimeOffset? AssignedAt { get; set; }

    public DateTimeOffset? StartedAt { get; set; }

    public DateTimeOffset? SubmittedAt { get; set; }

    public DateTimeOffset? ExpiresAt { get; set; }

    /// <summary>In-progress transcription field values (JSON), keyed by template field ids.</summary>
    [Column(TypeName = "jsonb")]
    public string? DraftResponseData { get; set; }

    [Required]
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public DateTimeOffset? UpdatedAt { get; set; }

    [ForeignKey(nameof(DocumentId))]
    public virtual FormSubmission Document { get; set; } = null!;

    [ForeignKey(nameof(DataEntryUserId))]
    public virtual User DataEntryUser { get; set; } = null!;

    [ForeignKey(nameof(UploadTemplateId))]
    public virtual Form UploadTemplate { get; set; } = null!;

    [ForeignKey(nameof(TranscriptionTemplateId))]
    public virtual Form TranscriptionTemplate { get; set; } = null!;

    public virtual ICollection<ReviewTask> ReviewTasks { get; set; } = new List<ReviewTask>();
}
