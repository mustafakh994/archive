namespace FormsManagementApi.DTOs;

/// <summary>One row on "My reviewed documents" — a completed review (Approved or Rejected).</summary>
public class MyReviewedDocumentRowDto
{
    public Guid ReviewTaskId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid TranscriptionTaskId { get; set; }

    /// <summary>Document workflow status at the time of listing (e.g. Archived, Rejected).</summary>
    public string DocumentStatus { get; set; } = string.Empty;

    /// <summary>Terminal review-task status: Approved or Rejected.</summary>
    public string ReviewTaskStatus { get; set; } = string.Empty;

    /// <summary>Reviewer decision: Approved or Rejected.</summary>
    public string Decision { get; set; } = string.Empty;

    public DateTimeOffset? ReviewedAt { get; set; }

    public string FormName { get; set; } = string.Empty;
    public DateTimeOffset SubmittedAt { get; set; }
    public string? SubmitterEmail { get; set; }

    /// <summary>Reviewer notes captured at completion time (especially for rejection).</summary>
    public string? Notes { get; set; }
}
