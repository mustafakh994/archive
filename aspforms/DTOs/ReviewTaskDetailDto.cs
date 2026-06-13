namespace FormsManagementApi.DTOs;

/// <summary>Document review workspace for the assigned reviewer only.</summary>
public class ReviewTaskDetailDto
{
    public Guid ReviewTaskId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid TranscriptionTaskId { get; set; }

    /// <summary>Transcription template form id (<see cref="Form"/> with fields to display).</summary>
    public Guid TranscriptionTemplateId { get; set; }
    public string DocumentStatus { get; set; } = string.Empty;
    public string ReviewTaskStatus { get; set; } = string.Empty;
    public string FormName { get; set; } = string.Empty;

    /// <summary>When the uploaded document was originally submitted.</summary>
    public DateTimeOffset DocumentSubmittedAt { get; set; }

    /// <summary>When the data entry user submitted the transcription for review (nullable if not submitted yet).</summary>
    public DateTimeOffset? TranscriptionSubmittedAt { get; set; }

    /// <summary>Display name of the assigned data entry user (name, else email).</summary>
    public string DataEntryUserName { get; set; } = string.Empty;

    /// <summary>Notes from the most recent completed reviewer rejection on this document, if any.</summary>
    public string? PreviousRejectionNotes { get; set; }

    public string? DraftTranscriptionJson { get; set; }

    /// <summary>Title of the transcription template (for reviewer context).</summary>
    public string TranscriptionTemplateTitle { get; set; } = string.Empty;

    /// <summary>JSON string of the transcription template <c>formSchema</c> (same shape as transcription workspace).</summary>
    public string? TranscriptionFormSchemaJson { get; set; }

    public string? UploadResponseDataJson { get; set; }
    public List<string> ImageUrls { get; set; } = new();
}
