using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using FormsManagementApi.Data;
using FormsManagementApi.DTOs;
using FormsManagementApi.Helpers;
using FormsManagementApi.Models;

namespace FormsManagementApi.Services;

public class TranscriptionTaskService : ITranscriptionTaskService
{
    private readonly ApplicationDbContext _context;

    public TranscriptionTaskService(ApplicationDbContext context)
    {
        _context = context;
    }

    private static bool IsTranscriptionEditingLocked(TranscriptionTask task, FormSubmission doc)
    {
        if (task.Status is TranscriptionTaskStatus.Submitted or TranscriptionTaskStatus.SubmittedForReview)
        {
            return true;
        }

        return doc.DocumentStatus switch
        {
            DocumentWorkflowStatus.SubmittedForReview => true,
            DocumentWorkflowStatus.AvailableForReview => true,
            DocumentWorkflowStatus.ReservedForReview => true,
            DocumentWorkflowStatus.ReviewInProgress => true,
            DocumentWorkflowStatus.Approved => true,
            DocumentWorkflowStatus.Archived => true,
            _ => false,
        };
    }

    private static bool IsEmptyTranscriptionFieldValue(JsonElement v)
    {
        switch (v.ValueKind)
        {
            case JsonValueKind.Null:
            case JsonValueKind.Undefined:
                return true;
            case JsonValueKind.String:
                return string.IsNullOrWhiteSpace(v.GetString());
            case JsonValueKind.Array:
                return v.GetArrayLength() == 0;
            case JsonValueKind.Object:
                return !v.EnumerateObject().Any();
            default:
                return false;
        }
    }

    private static (bool Ok, string Message) ValidateRequiredTranscriptionFields(string? formSchemaJson, string responseDataJson)
    {
        if (string.IsNullOrWhiteSpace(formSchemaJson))
        {
            return (true, string.Empty);
        }

        JsonDocument schemaDoc;
        try
        {
            schemaDoc = JsonDocument.Parse(formSchemaJson);
        }
        catch
        {
            return (false, "Transcription template schema is invalid JSON.");
        }

        using (schemaDoc)
        {
            if (!schemaDoc.RootElement.TryGetProperty("fields", out var fieldsEl) ||
                fieldsEl.ValueKind != JsonValueKind.Array)
            {
                return (true, string.Empty);
            }

            JsonDocument dataDoc;
            try
            {
                dataDoc = string.IsNullOrWhiteSpace(responseDataJson)
                    ? JsonDocument.Parse("{}")
                    : JsonDocument.Parse(responseDataJson);
            }
            catch
            {
                return (false, "Transcription response data is invalid JSON.");
            }

            using (dataDoc)
            {
                var data = dataDoc.RootElement;
                var missing = new List<string>();

                foreach (var field in fieldsEl.EnumerateArray())
                {
                    if (field.ValueKind != JsonValueKind.Object)
                    {
                        continue;
                    }

                    if (!field.TryGetProperty("type", out var typeProp))
                    {
                        continue;
                    }

                    var type = typeProp.GetString() ?? string.Empty;
                    if (type.StartsWith("display_", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    var hasProps = field.TryGetProperty("properties", out var props) && props.ValueKind == JsonValueKind.Object;
                    var required = hasProps && props.TryGetProperty("required", out var reqEl) && reqEl.ValueKind == JsonValueKind.True;
                    if (!required)
                    {
                        continue;
                    }

                    if (!field.TryGetProperty("id", out var idEl) || idEl.ValueKind != JsonValueKind.String)
                    {
                        continue;
                    }

                    var id = idEl.GetString();
                    if (string.IsNullOrEmpty(id))
                    {
                        continue;
                    }

                    if (!data.TryGetProperty(id!, out var val))
                    {
                        missing.Add(id!);
                        continue;
                    }

                    if (IsEmptyTranscriptionFieldValue(val))
                    {
                        missing.Add(id!);
                    }
                }

                return missing.Count == 0
                    ? (true, string.Empty)
                    : (false, $"Required fields are missing or empty: {string.Join(", ", missing)}");
            }
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<TranscriptionWorkspaceDto>> GetWorkspaceAsync(Guid taskId, Guid currentUserId)
    {
        try
        {
            var task = await _context.TranscriptionTasks
                .AsNoTracking()
                .Include(t => t.Document)
                .ThenInclude(d => d!.Form)
                .Include(t => t.TranscriptionTemplate)
                .Include(t => t.UploadTemplate)
                .FirstOrDefaultAsync(t => t.Id == taskId);

            if (task == null)
            {
                return ApiResponse<TranscriptionWorkspaceDto>.ErrorResponse("Transcription task not found.");
            }

            if (task.DataEntryUserId != currentUserId)
            {
                return ApiResponse<TranscriptionWorkspaceDto>.ErrorResponse("You are not assigned to this transcription task.");
            }

            var doc = task.Document;
            var viewable = doc.DocumentStatus is DocumentWorkflowStatus.ReservedForTranscription
                or DocumentWorkflowStatus.TranscriptionInProgress
                or DocumentWorkflowStatus.Rejected
                or DocumentWorkflowStatus.SubmittedForReview
                or DocumentWorkflowStatus.AvailableForReview;

            if (!viewable)
            {
                return ApiResponse<TranscriptionWorkspaceDto>.ErrorResponse(
                    "This document is not available in the transcription workspace.");
            }

            var readOnly = IsTranscriptionEditingLocked(task, doc);

            var imageUrls = FormSubmissionImageExtractor.ExtractFromResponseJson(doc.ResponseData);

            return ApiResponse<TranscriptionWorkspaceDto>.SuccessResponse(
                new TranscriptionWorkspaceDto
                {
                    TaskId = task.Id,
                    DocumentId = doc.Id,
                    DocumentStatus = doc.DocumentStatus.ToString(),
                    TaskStatus = task.Status.ToString(),
                    ReadOnly = readOnly,
                    UploadTemplateTitle = task.UploadTemplate.Title ?? task.UploadTemplate.Name,
                    TranscriptionTemplateTitle = task.TranscriptionTemplate.Title ?? task.TranscriptionTemplate.Name,
                    ImageUrls = imageUrls,
                    TranscriptionFormSchemaJson = task.TranscriptionTemplate.FormSchema,
                    DraftResponseDataJson = task.DraftResponseData,
                },
                "Workspace loaded successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<TranscriptionWorkspaceDto>.ErrorResponse(
                $"An error occurred while loading the transcription workspace: {ex.Message}");
        }
    }

    /// <inheritdoc />
    /// <summary>
    /// Saves transcription field values to the task draft. Keeps <see cref="TranscriptionTask.DataEntryUserId"/> unchanged,
    /// sets <see cref="FormSubmission.DocumentStatus"/> to <see cref="DocumentWorkflowStatus.TranscriptionInProgress"/>
    /// (never review states — reviewer queues must use <see cref="DocumentWorkflowStatus.SubmittedForReview"/> and later).
    /// </summary>
    public async Task<ApiResponse<bool>> SaveDraftAsync(Guid taskId, Guid currentUserId, SaveTranscriptionDraftDto dto)
    {
        try
        {
            var task = await _context.TranscriptionTasks
                .Include(t => t.Document)
                .FirstOrDefaultAsync(t => t.Id == taskId);

            if (task == null)
            {
                return ApiResponse<bool>.ErrorResponse("Transcription task not found.");
            }

            if (task.DataEntryUserId != currentUserId)
            {
                return ApiResponse<bool>.ErrorResponse("You are not assigned to this transcription task.");
            }

            if (IsTranscriptionEditingLocked(task, task.Document))
            {
                return ApiResponse<bool>.ErrorResponse("This task is read-only and cannot be edited.");
            }

            if (task.Document.DocumentStatus is not (DocumentWorkflowStatus.ReservedForTranscription
                    or DocumentWorkflowStatus.TranscriptionInProgress
                    or DocumentWorkflowStatus.Rejected))
            {
                return ApiResponse<bool>.ErrorResponse("Draft cannot be saved for this document status.");
            }

            var now = DateTimeOffset.UtcNow;
            var payload = dto.ResponseData.HasValue ? dto.ResponseData.Value.GetRawText() : "{}";

            task.DraftResponseData = payload;
            task.UpdatedAt = now;

            // Always keep the document in active transcription — never SubmittedForReview on draft save.
            // Reviewer-facing lists must filter on review statuses only, not TranscriptionInProgress.
            task.Document.DocumentStatus = DocumentWorkflowStatus.TranscriptionInProgress;

            if (task.Status is TranscriptionTaskStatus.Pending or TranscriptionTaskStatus.Assigned)
            {
                task.Status = TranscriptionTaskStatus.InProgress;
                task.StartedAt ??= now;
            }

            await _context.SaveChangesAsync();

            return ApiResponse<bool>.SuccessResponse(true, "Draft saved successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<bool>.ErrorResponse($"Failed to save draft: {ex.Message}");
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<bool>> SubmitForReviewAsync(Guid taskId, Guid currentUserId, SubmitTranscriptionForReviewDto? dto)
    {
        try
        {
            var task = await _context.TranscriptionTasks
                .Include(t => t.Document)
                .Include(t => t.TranscriptionTemplate)
                .FirstOrDefaultAsync(t => t.Id == taskId);

            if (task == null)
            {
                return ApiResponse<bool>.ErrorResponse("Transcription task not found.");
            }

            if (task.DataEntryUserId != currentUserId)
            {
                return ApiResponse<bool>.ErrorResponse("You are not assigned to this transcription task.");
            }

            if (IsTranscriptionEditingLocked(task, task.Document))
            {
                return ApiResponse<bool>.ErrorResponse("This transcription has already been submitted and cannot be edited.");
            }

            if (task.Document.DocumentStatus is not (DocumentWorkflowStatus.ReservedForTranscription
                    or DocumentWorkflowStatus.TranscriptionInProgress
                    or DocumentWorkflowStatus.Rejected))
            {
                return ApiResponse<bool>.ErrorResponse("This document cannot be submitted for review from its current status.");
            }

            string payload;
            if (dto?.ResponseData is JsonElement bodyEl
                && bodyEl.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null))
            {
                payload = bodyEl.GetRawText();
            }
            else
            {
                payload = string.IsNullOrWhiteSpace(task.DraftResponseData) ? "{}" : task.DraftResponseData;
            }

            var (valid, validationMessage) = ValidateRequiredTranscriptionFields(
                task.TranscriptionTemplate.FormSchema,
                payload);
            if (!valid)
            {
                return ApiResponse<bool>.ErrorResponse(validationMessage);
            }

            var now = DateTimeOffset.UtcNow;
            task.DraftResponseData = payload;
            task.Status = TranscriptionTaskStatus.SubmittedForReview;
            task.SubmittedAt = now;
            task.UpdatedAt = now;
            task.Document.DocumentStatus = DocumentWorkflowStatus.AvailableForReview;

            await _context.SaveChangesAsync();

            return ApiResponse<bool>.SuccessResponse(true, "Submitted for review successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<bool>.ErrorResponse($"Failed to submit for review: {ex.Message}");
        }
    }

}
