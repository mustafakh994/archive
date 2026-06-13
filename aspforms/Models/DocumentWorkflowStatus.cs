namespace FormsManagementApi.Models;

public enum DocumentWorkflowStatus
{
    AvailableForTranscription = 0,
    ReservedForTranscription = 1,
    TranscriptionInProgress = 2,
    SubmittedForReview = 3,
    AvailableForReview = 4,
    ReservedForReview = 5,
    ReviewInProgress = 6,
    Approved = 7,
    Rejected = 8,
    Archived = 9
}
