using System.Text.Json;
using FormsManagementApi.DTOs;

namespace FormsManagementApi.Services;

public interface IMistralOcrService
{
    Task<ApiResponse<JsonElement>> ProcessFileAsync(Guid fileId, OcrProcessRequestDto request);
    Task<ApiResponse<JsonElement>> ProcessAttachmentUrlAsync(string attachmentUrl, OcrProcessRequestDto request, string? archiveToken = null);
    Task<ApiResponse<OcrBatchCreateResponseDto>> CreateBatchAsync(OcrBatchCreateRequestDto request);
    Task<ApiResponse<OcrBatchStatusResponseDto>> GetBatchAsync(string batchJobId);
}
