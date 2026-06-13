namespace FormsManagementApi.DTOs;

/// <summary>One row on &quot;My review documents&quot; for the current reviewer.</summary>
public class MyReviewDocumentRowDto
{
    public Guid ReviewTaskId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid TranscriptionTaskId { get; set; }
    public string DocumentStatus { get; set; } = string.Empty;
    public string ReviewTaskStatus { get; set; } = string.Empty;
    public DateTimeOffset? ReviewTaskAssignedAt { get; set; }
    public DateTimeOffset? ReviewTaskStartedAt { get; set; }
    public DateTimeOffset? ReviewTaskExpiresAt { get; set; }
    public string FormName { get; set; } = string.Empty;
    public DateTimeOffset SubmittedAt { get; set; }
    public string? SubmitterEmail { get; set; }
}
