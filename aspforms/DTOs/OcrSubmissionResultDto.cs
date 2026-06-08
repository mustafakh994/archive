namespace FormsManagementApi.DTOs;

public class OcrSubmissionResultListItemDto
{
    public Guid Id { get; set; }
    public Guid SubmissionId { get; set; }
    public string? FormTitle { get; set; }
    public string? SubmitterEmail { get; set; }
    public string? AttachmentUrl { get; set; }
    public string? OcrModel { get; set; }
    public string? Status { get; set; }
    public string? ExtractedTextPreview { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public class OcrSubmissionResultDetailsDto
{
    public Guid Id { get; set; }
    public Guid SubmissionId { get; set; }
    public string? FormTitle { get; set; }
    public string? SubmitterEmail { get; set; }
    public string? AttachmentUrl { get; set; }
    public string? OcrModel { get; set; }
    public string? Status { get; set; }
    public string? ExtractedTextPreview { get; set; }
    public string RawResultJson { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; }
}

public class OcrSubmissionResultsQueryDto : PaginationDto
{
    public Guid? SubmissionId { get; set; }
    public string? Status { get; set; }
    public string? Model { get; set; }
    public DateTimeOffset? FromDate { get; set; }
    public DateTimeOffset? ToDate { get; set; }
}
