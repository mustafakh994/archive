using FormsManagementApi.DTOs;

namespace FormsManagementApi.Services;

public interface ITranscriptionTaskService
{
    Task<ApiResponse<TranscriptionWorkspaceDto>> GetWorkspaceAsync(Guid taskId, Guid currentUserId);

    Task<ApiResponse<bool>> SaveDraftAsync(Guid taskId, Guid currentUserId, SaveTranscriptionDraftDto dto);

    Task<ApiResponse<bool>> SubmitForReviewAsync(Guid taskId, Guid currentUserId, SubmitTranscriptionForReviewDto? dto);
}
