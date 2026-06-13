namespace FormsManagementApi.DTOs;

public class ReserveForTranscriptionRequestDto
{
    public List<Guid> DocumentIds { get; set; } = new();
}

public class ReserveForTranscriptionResultDto
{
    public int ReservedCount { get; set; }
    public List<Guid> TaskIds { get; set; } = new();
}
