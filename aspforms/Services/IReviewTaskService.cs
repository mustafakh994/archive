using FormsManagementApi.DTOs;

namespace FormsManagementApi.Services;

public interface IReviewTaskService
{
    Task<ApiResponse<PagedResult<MyReviewDocumentRowDto>>> GetMyReviewDocumentsAsync(
        Guid reviewerId,
        PaginationDto pagination);

    /// <summary>
    /// History of review tasks the reviewer has completed (Approved or Rejected).
    /// Optionally filtered by decision ("Approved" / "Rejected").
    /// </summary>
    Task<ApiResponse<PagedResult<MyReviewedDocumentRowDto>>> GetMyReviewedDocumentsAsync(
        Guid reviewerId,
        string? decision,
        PaginationDto pagination);

    Task<ApiResponse<ReviewTaskDetailDto>> GetReviewTaskDetailForReviewerAsync(
        Guid reviewTaskId,
        Guid reviewerId);

    Task<ApiResponse<bool>> StartReviewAsync(Guid reviewTaskId, Guid reviewerId);

    Task<ApiResponse<bool>> CompleteReviewAsync(
        Guid reviewTaskId,
        Guid reviewerId,
        CompleteReviewRequestDto dto);
}
