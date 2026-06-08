using System.Text.Json;

namespace FormsManagementApi.DTOs;

public class OcrProcessRequestDto
{
    public Guid? SubmissionId { get; set; }
    public string? Model { get; set; }
    public string? TableFormat { get; set; }
    public bool? ExtractHeader { get; set; }
    public bool? ExtractFooter { get; set; }
    public string? ConfidenceScoresGranularity { get; set; }
    public bool? IncludeImageBase64 { get; set; }
    public string? AttachmentUrl { get; set; }
}

public class OcrBatchCreateRequestDto : OcrProcessRequestDto
{
    public List<Guid> FileIds { get; set; } = new();
    public List<string> AttachmentUrls { get; set; } = new();
    public Dictionary<string, string>? Metadata { get; set; }
}

public class OcrBatchCreateResponseDto
{
    public string BatchJobId { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Endpoint { get; set; } = "/v1/ocr";
    public int RequestCount { get; set; }
}

public class OcrBatchStatusResponseDto
{
    public string BatchJobId { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string? OutputFileId { get; set; }
    public string? ErrorFileId { get; set; }
    public JsonElement Raw { get; set; }
}
