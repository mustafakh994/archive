namespace FormsManagementApi.DTOs;

/// <summary>
/// One row on the "my transcription documents" list: an upload submission tied to the caller's transcription task.
/// </summary>
public class MyTranscriptionDocumentRowDto
{
    public Guid DocumentId { get; set; }
    public Guid TranscriptionTaskId { get; set; }
    public string DocumentStatus { get; set; } = string.Empty;
    public string TranscriptionTaskStatus { get; set; } = string.Empty;
    public DateTimeOffset? TaskAssignedAt { get; set; }
    public DateTimeOffset? TaskStartedAt { get; set; }
    public DateTimeOffset? TaskExpiresAt { get; set; }
    public string FormName { get; set; } = string.Empty;
    public DateTimeOffset SubmittedAt { get; set; }
    public string? SubmitterEmail { get; set; }
    /// <summary>Optional reviewer notes when the document is rejected; populated when the workflow stores them.</summary>
    public string? RejectionNotes { get; set; }
}
