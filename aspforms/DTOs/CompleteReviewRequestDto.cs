namespace FormsManagementApi.DTOs;

public class CompleteReviewRequestDto
{
    /// <summary>Approved or Rejected (case-insensitive).</summary>
    public string Decision { get; set; } = string.Empty;

    public string? Notes { get; set; }
}
