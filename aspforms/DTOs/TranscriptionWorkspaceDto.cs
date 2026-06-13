using System.Text.Json;

namespace FormsManagementApi.DTOs;

public class TranscriptionWorkspaceDto
{
    public Guid TaskId { get; set; }
    public Guid DocumentId { get; set; }
    public string DocumentStatus { get; set; } = string.Empty;
    public string TaskStatus { get; set; } = string.Empty;
    public bool ReadOnly { get; set; }
    public string UploadTemplateTitle { get; set; } = string.Empty;
    public string TranscriptionTemplateTitle { get; set; } = string.Empty;
    public List<string> ImageUrls { get; set; } = new();
    /// <summary>JSON string of the transcription template <c>formSchema</c> (fields, etc.).</summary>
    public string? TranscriptionFormSchemaJson { get; set; }
    /// <summary>JSON string of saved draft field values.</summary>
    public string? DraftResponseDataJson { get; set; }
}

public class SaveTranscriptionDraftDto
{
    /// <summary>Field id → value map as JSON object.</summary>
    public JsonElement? ResponseData { get; set; }
}

/// <summary>Optional final payload when submitting in one request (otherwise the saved draft is used).</summary>
public class SubmitTranscriptionForReviewDto
{
    public JsonElement? ResponseData { get; set; }
}
