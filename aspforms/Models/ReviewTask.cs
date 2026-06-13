using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace FormsManagementApi.Models;

/// <summary>
/// Assignment for a reviewer to approve or reject a transcribed document.
/// </summary>
public class ReviewTask
{
    [Key]
    public Guid Id { get; set; } = Guid.NewGuid();

    [Required]
    public Guid DocumentId { get; set; }

    [Required]
    public Guid TranscriptionTaskId { get; set; }

    [Required]
    public Guid ReviewerId { get; set; }

    [Required]
    public ReviewTaskStatus Status { get; set; } = ReviewTaskStatus.Pending;

    public DateTimeOffset? AssignedAt { get; set; }

    public DateTimeOffset? StartedAt { get; set; }

    public DateTimeOffset? ReviewedAt { get; set; }

    public DateTimeOffset? ExpiresAt { get; set; }

    public ReviewDecision? Decision { get; set; }

    [Column(TypeName = "text")]
    public string? Notes { get; set; }

    [Required]
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public DateTimeOffset? UpdatedAt { get; set; }

    [ForeignKey(nameof(DocumentId))]
    public virtual FormSubmission Document { get; set; } = null!;

    [ForeignKey(nameof(TranscriptionTaskId))]
    public virtual TranscriptionTask TranscriptionTask { get; set; } = null!;

    [ForeignKey(nameof(ReviewerId))]
    public virtual User Reviewer { get; set; } = null!;
}
