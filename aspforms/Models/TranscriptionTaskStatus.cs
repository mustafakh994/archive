namespace FormsManagementApi.Models;

public enum TranscriptionTaskStatus
{
    Pending = 0,
    Assigned = 1,
    InProgress = 2,
    Submitted = 3,
    Expired = 4,
    Cancelled = 5,
    /// <summary>Transcription finalized and sent to reviewers; data must not be edited.</summary>
    SubmittedForReview = 6,
}
