namespace FormsManagementApi.DTOs;

public class ReserveForReviewRequestDto
{
    public List<Guid> DocumentIds { get; set; } = new();
}

public class ReserveForReviewResultDto
{
    public int ReservedCount { get; set; }
    public List<Guid> ReviewTaskIds { get; set; } = new();
}
