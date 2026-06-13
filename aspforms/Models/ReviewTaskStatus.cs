namespace FormsManagementApi.Models;

/// <summary>Lifecycle state of a reviewer assignment for a transcription.</summary>
public enum ReviewTaskStatus
{
    Pending = 0,
    Assigned = 1,
    InProgress = 2,
    Completed = 3,
    Cancelled = 4,
    Expired = 5,
    /// <summary>Reviewer approved the document (terminal success).</summary>
    Approved = 6,
    /// <summary>Reviewer rejected; document returned to data entry.</summary>
    Rejected = 7,
}
