using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using FormsManagementApi.Data;
using FormsManagementApi.DTOs;
using FormsManagementApi.Helpers;
using FormsManagementApi.Models;

namespace FormsManagementApi.Services;

public class ReviewTaskService : IReviewTaskService
{
    private readonly ApplicationDbContext _context;

    public ReviewTaskService(ApplicationDbContext context)
    {
        _context = context;
    }

    /// <inheritdoc />
    public async Task<ApiResponse<PagedResult<MyReviewDocumentRowDto>>> GetMyReviewDocumentsAsync(
        Guid reviewerId,
        PaginationDto pagination)
    {
        try
        {
            if (pagination.Page < 1)
            {
                return ApiResponse<PagedResult<MyReviewDocumentRowDto>>.ErrorResponse(
                    "Page number must be greater than 0.");
            }

            if (pagination.PageSize < 1 || pagination.PageSize > 100)
            {
                return ApiResponse<PagedResult<MyReviewDocumentRowDto>>.ErrorResponse(
                    "Page size must be between 1 and 100.");
            }

            var allowedDocStatuses = new[]
            {
                DocumentWorkflowStatus.ReservedForReview,
                DocumentWorkflowStatus.ReviewInProgress,
            };

            var activeTaskStatuses = new[] { ReviewTaskStatus.Assigned, ReviewTaskStatus.InProgress };

            var baseQuery = _context.ReviewTasks
                .AsNoTracking()
                .Include(r => r.Document)
                .ThenInclude(d => d!.Form)
                .ThenInclude(f => f!.Department)
                .Include(r => r.TranscriptionTask)
                .Where(r => r.ReviewerId == reviewerId)
                .Where(r => activeTaskStatuses.Contains(r.Status))
                .Where(r => allowedDocStatuses.Contains(r.Document.DocumentStatus));

            var orderedQuery =
                !string.IsNullOrWhiteSpace(pagination.SortBy) &&
                pagination.SortBy.Equals("submittedAt", StringComparison.OrdinalIgnoreCase)
                    ? (pagination.SortDescending
                        ? baseQuery.OrderByDescending(r => r.Document!.SubmittedAt)
                        : baseQuery.OrderBy(r => r.Document!.SubmittedAt))
                    : baseQuery.OrderByDescending(r => r.Document!.SubmittedAt);

            var totalItems = await orderedQuery.CountAsync();

            var pageItems = await orderedQuery
                .Skip((pagination.Page - 1) * pagination.PageSize)
                .Take(pagination.PageSize)
                .ToListAsync();

            var rows = new List<MyReviewDocumentRowDto>(pageItems.Count);
            foreach (var r in pageItems)
            {
                var doc = r.Document!;
                var formName = doc.Form?.Department != null
                    ? $"{doc.Form.Name} ({doc.Form.Department.Name})"
                    : doc.Form?.Name ?? "—";

                rows.Add(new MyReviewDocumentRowDto
                {
                    ReviewTaskId = r.Id,
                    DocumentId = doc.Id,
                    TranscriptionTaskId = r.TranscriptionTaskId,
                    DocumentStatus = doc.DocumentStatus.ToString(),
                    ReviewTaskStatus = r.Status.ToString(),
                    ReviewTaskAssignedAt = r.AssignedAt,
                    ReviewTaskStartedAt = r.StartedAt,
                    ReviewTaskExpiresAt = r.ExpiresAt,
                    FormName = formName,
                    SubmittedAt = doc.SubmittedAt,
                    SubmitterEmail = doc.SubmitterEmail,
                });
            }

            var paged = new PagedResult<MyReviewDocumentRowDto>(rows, totalItems, pagination.Page, pagination.PageSize);
            return ApiResponse<PagedResult<MyReviewDocumentRowDto>>.SuccessResponse(
                paged,
                "My review documents retrieved successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<PagedResult<MyReviewDocumentRowDto>>.ErrorResponse(
                $"An error occurred while loading review documents: {ex.Message}");
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<PagedResult<MyReviewedDocumentRowDto>>> GetMyReviewedDocumentsAsync(
        Guid reviewerId,
        string? decision,
        PaginationDto pagination)
    {
        try
        {
            if (pagination.Page < 1)
            {
                return ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.ErrorResponse(
                    "Page number must be greater than 0.");
            }

            if (pagination.PageSize < 1 || pagination.PageSize > 100)
            {
                return ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.ErrorResponse(
                    "Page size must be between 1 and 100.");
            }

            // Decision filter: optional. When provided it must parse to Approved or Rejected.
            ReviewDecision? decisionFilter = null;
            if (!string.IsNullOrWhiteSpace(decision))
            {
                if (!Enum.TryParse<ReviewDecision>(decision.Trim(), true, out var parsed) ||
                    (parsed != ReviewDecision.Approved && parsed != ReviewDecision.Rejected))
                {
                    return ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.ErrorResponse(
                        "Decision filter must be Approved or Rejected.");
                }

                decisionFilter = parsed;
            }

            // Terminal review-task statuses set by CompleteReviewAsync.
            var completedTaskStatuses = new[] { ReviewTaskStatus.Approved, ReviewTaskStatus.Rejected };

            var baseQuery = _context.ReviewTasks
                .AsNoTracking()
                .Include(r => r.Document)
                .ThenInclude(d => d!.Form)
                .ThenInclude(f => f!.Department)
                .Where(r => r.ReviewerId == reviewerId)
                .Where(r => completedTaskStatuses.Contains(r.Status));

            if (decisionFilter.HasValue)
            {
                baseQuery = baseQuery.Where(r => r.Decision == decisionFilter.Value);
            }

            // Default sort: most-recently-reviewed first; allow submittedAt as alternative.
            var orderedQuery =
                !string.IsNullOrWhiteSpace(pagination.SortBy) &&
                pagination.SortBy.Equals("submittedAt", StringComparison.OrdinalIgnoreCase)
                    ? (pagination.SortDescending
                        ? baseQuery.OrderByDescending(r => r.Document!.SubmittedAt)
                        : baseQuery.OrderBy(r => r.Document!.SubmittedAt))
                    : (pagination.SortDescending
                        ? baseQuery.OrderByDescending(r => r.ReviewedAt ?? r.UpdatedAt ?? r.CreatedAt)
                        : baseQuery.OrderBy(r => r.ReviewedAt ?? r.UpdatedAt ?? r.CreatedAt));

            var totalItems = await orderedQuery.CountAsync();

            var pageItems = await orderedQuery
                .Skip((pagination.Page - 1) * pagination.PageSize)
                .Take(pagination.PageSize)
                .ToListAsync();

            var rows = new List<MyReviewedDocumentRowDto>(pageItems.Count);
            foreach (var r in pageItems)
            {
                var doc = r.Document!;
                var formName = doc.Form?.Department != null
                    ? $"{doc.Form.Name} ({doc.Form.Department.Name})"
                    : doc.Form?.Name ?? "—";

                rows.Add(new MyReviewedDocumentRowDto
                {
                    ReviewTaskId = r.Id,
                    DocumentId = doc.Id,
                    TranscriptionTaskId = r.TranscriptionTaskId,
                    DocumentStatus = doc.DocumentStatus.ToString(),
                    ReviewTaskStatus = r.Status.ToString(),
                    Decision = (r.Decision ?? (r.Status == ReviewTaskStatus.Approved
                        ? ReviewDecision.Approved
                        : ReviewDecision.Rejected)).ToString(),
                    ReviewedAt = r.ReviewedAt ?? r.UpdatedAt,
                    FormName = formName,
                    SubmittedAt = doc.SubmittedAt,
                    SubmitterEmail = doc.SubmitterEmail,
                    Notes = r.Notes,
                });
            }

            var paged = new PagedResult<MyReviewedDocumentRowDto>(rows, totalItems, pagination.Page, pagination.PageSize);
            return ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.SuccessResponse(
                paged,
                "My reviewed documents retrieved successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.ErrorResponse(
                $"An error occurred while loading reviewed documents: {ex.Message}");
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<ReviewTaskDetailDto>> GetReviewTaskDetailForReviewerAsync(
        Guid reviewTaskId,
        Guid reviewerId)
    {
        try
        {
            var task = await _context.ReviewTasks
                .AsNoTracking()
                .Include(r => r.Document)
                .ThenInclude(d => d!.Form)
                .ThenInclude(f => f!.Department)
                .Include(r => r.TranscriptionTask)
                .ThenInclude(t => t!.DataEntryUser)
                .Include(r => r.TranscriptionTask)
                .ThenInclude(t => t!.TranscriptionTemplate)
                .FirstOrDefaultAsync(r => r.Id == reviewTaskId);

            if (task == null)
            {
                return ApiResponse<ReviewTaskDetailDto>.ErrorResponse("Review task not found.");
            }

            if (task.ReviewerId != reviewerId)
            {
                return ApiResponse<ReviewTaskDetailDto>.ErrorResponse("You are not assigned to this review task.");
            }

            var doc = task.Document!;
            var viewable = doc.DocumentStatus is DocumentWorkflowStatus.ReservedForReview
                or DocumentWorkflowStatus.ReviewInProgress;
            if (!viewable)
            {
                return ApiResponse<ReviewTaskDetailDto>.ErrorResponse(
                    "This document is not open for review in your queue.");
            }

            var formName = doc.Form?.Department != null
                ? $"{doc.Form.Name} ({doc.Form.Department.Name})"
                : doc.Form?.Name ?? "—";

            var images = FormSubmissionImageExtractor.ExtractFromResponseJson(doc.ResponseData);

            var deUser = task.TranscriptionTask?.DataEntryUser;
            var dataEntryDisplay = string.IsNullOrWhiteSpace(deUser?.Name)
                ? (string.IsNullOrWhiteSpace(deUser?.Email) ? "—" : deUser!.Email)
                : deUser!.Name!;

            var previousRejectionNotes = await _context.ReviewTasks.AsNoTracking()
                .Where(rt =>
                    rt.DocumentId == doc.Id &&
                    rt.Id != task.Id &&
                    rt.Decision == ReviewDecision.Rejected &&
                    (rt.Status == ReviewTaskStatus.Completed || rt.Status == ReviewTaskStatus.Rejected) &&
                    rt.Notes != null &&
                    rt.Notes != string.Empty)
                .OrderByDescending(rt => rt.ReviewedAt ?? rt.UpdatedAt ?? rt.CreatedAt)
                .Select(rt => rt.Notes)
                .FirstOrDefaultAsync();

            var transcriptionTemplate = task.TranscriptionTask?.TranscriptionTemplate;
            var transcriptionTemplateId = task.TranscriptionTask!.TranscriptionTemplateId;

            // Prefer navigation FormSchema; if empty, load from Forms row or latest FormSchemaVersions (same source as /api/forms/{id}).
            var schemaJson = transcriptionTemplate?.FormSchema;
            if (string.IsNullOrWhiteSpace(schemaJson))
            {
                schemaJson = await _context.Forms.AsNoTracking()
                    .Where(f => f.Id == transcriptionTemplateId)
                    .Select(f => f.FormSchema)
                    .FirstOrDefaultAsync();
            }

            if (string.IsNullOrWhiteSpace(schemaJson))
            {
                schemaJson = await _context.FormSchemaVersions.AsNoTracking()
                    .Where(v => v.FormId == transcriptionTemplateId)
                    .OrderByDescending(v => v.VersionNumber)
                    .Select(v => v.SchemaData)
                    .FirstOrDefaultAsync();
            }

            return ApiResponse<ReviewTaskDetailDto>.SuccessResponse(
                new ReviewTaskDetailDto
                {
                    ReviewTaskId = task.Id,
                    DocumentId = doc.Id,
                    TranscriptionTaskId = task.TranscriptionTaskId,
                    TranscriptionTemplateId = transcriptionTemplateId,
                    DocumentStatus = doc.DocumentStatus.ToString(),
                    ReviewTaskStatus = task.Status.ToString(),
                    FormName = formName,
                    DocumentSubmittedAt = doc.SubmittedAt,
                    TranscriptionSubmittedAt = task.TranscriptionTask?.SubmittedAt,
                    DataEntryUserName = dataEntryDisplay,
                    PreviousRejectionNotes = previousRejectionNotes,
                    DraftTranscriptionJson = task.TranscriptionTask?.DraftResponseData,
                    TranscriptionTemplateTitle = transcriptionTemplate?.Title ?? transcriptionTemplate?.Name ?? string.Empty,
                    TranscriptionFormSchemaJson = schemaJson,
                    UploadResponseDataJson = doc.ResponseData,
                    ImageUrls = images,
                },
                "Review task loaded successfully.");
        }
        catch (Exception ex)
        {
            return ApiResponse<ReviewTaskDetailDto>.ErrorResponse(
                $"An error occurred while loading the review task: {ex.Message}");
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<bool>> StartReviewAsync(Guid reviewTaskId, Guid reviewerId)
    {
        try
        {
            var task = await _context.ReviewTasks
                .Include(r => r.Document)
                .FirstOrDefaultAsync(r => r.Id == reviewTaskId);

            if (task == null)
            {
                return ApiResponse<bool>.ErrorResponse("Review task not found.");
            }

            if (task.ReviewerId != reviewerId)
            {
                return ApiResponse<bool>.ErrorResponse("You are not assigned to this review task.");
            }

            if (task.Status != ReviewTaskStatus.Assigned)
            {
                return ApiResponse<bool>.ErrorResponse("Review can only be started when the task is assigned.");
            }

            if (task.Document.DocumentStatus != DocumentWorkflowStatus.ReservedForReview)
            {
                return ApiResponse<bool>.ErrorResponse(
                    "The document is not in a state where review can be started.");
            }

            var now = DateTimeOffset.UtcNow;
            task.Status = ReviewTaskStatus.InProgress;
            task.StartedAt = now;
            task.UpdatedAt = now;
            task.Document.DocumentStatus = DocumentWorkflowStatus.ReviewInProgress;

            await _context.SaveChangesAsync();

            return ApiResponse<bool>.SuccessResponse(true, "Review started.");
        }
        catch (Exception ex)
        {
            return ApiResponse<bool>.ErrorResponse($"Failed to start review: {ex.Message}");
        }
    }

    /// <inheritdoc />
    public async Task<ApiResponse<bool>> CompleteReviewAsync(
        Guid reviewTaskId,
        Guid reviewerId,
        CompleteReviewRequestDto dto)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(dto.Decision))
            {
                return ApiResponse<bool>.ErrorResponse("Decision is required.");
            }

            if (!Enum.TryParse<ReviewDecision>(dto.Decision.Trim(), true, out var decision) ||
                decision == ReviewDecision.RequestChanges)
            {
                return ApiResponse<bool>.ErrorResponse("Decision must be Approved or Rejected.");
            }

            if (decision == ReviewDecision.Rejected && string.IsNullOrWhiteSpace(dto.Notes))
            {
                return ApiResponse<bool>.ErrorResponse("Notes are required when rejecting a document.");
            }

            var task = await _context.ReviewTasks
                .Include(r => r.Document)
                .ThenInclude(d => d!.Form)
                .Include(r => r.TranscriptionTask)
                .FirstOrDefaultAsync(r => r.Id == reviewTaskId);

            if (task == null)
            {
                return ApiResponse<bool>.ErrorResponse("Review task not found.");
            }

            if (task.ReviewerId != reviewerId)
            {
                return ApiResponse<bool>.ErrorResponse("You are not assigned to this review task.");
            }

            var canComplete =
                (task.Status == ReviewTaskStatus.Assigned &&
                 task.Document.DocumentStatus == DocumentWorkflowStatus.ReservedForReview) ||
                (task.Status == ReviewTaskStatus.InProgress &&
                 task.Document.DocumentStatus == DocumentWorkflowStatus.ReviewInProgress);

            if (!canComplete)
            {
                return ApiResponse<bool>.ErrorResponse(
                    "This review task cannot be completed from its current state.");
            }

            var now = DateTimeOffset.UtcNow;
            task.Decision = decision;
            task.ReviewedAt = now;
            task.UpdatedAt = now;
            task.Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim();

            if (decision == ReviewDecision.Approved)
            {
                task.Status = ReviewTaskStatus.Approved;
                task.Document.DocumentStatus = DocumentWorkflowStatus.Archived;

                var details = JsonSerializer.Serialize(new Dictionary<string, Guid?>
                {
                    ["reviewTaskId"] = task.Id,
                    ["documentId"] = task.DocumentId,
                    ["transcriptionTaskId"] = task.TranscriptionTaskId,
                    ["reviewerId"] = reviewerId,
                });

                _context.AuditLogs.Add(new AuditLog
                {
                    DepartmentId = task.Document.Form!.DepartmentId,
                    UserId = reviewerId,
                    Action = "DocumentApproved",
                    ResourceType = nameof(FormSubmission),
                    ResourceId = task.DocumentId,
                    Details = details,
                    CreatedAt = now,
                });
            }
            else
            {
                task.Status = ReviewTaskStatus.Rejected;
                task.Document.DocumentStatus = DocumentWorkflowStatus.Rejected;

                var tt = task.TranscriptionTask;
                if (tt != null)
                {
                    tt.Status = TranscriptionTaskStatus.InProgress;
                    tt.SubmittedAt = null;
                    tt.UpdatedAt = now;
                }

                var rejectDetails = JsonSerializer.Serialize(new
                {
                    reviewTaskId = task.Id,
                    documentId = task.DocumentId,
                    transcriptionTaskId = task.TranscriptionTaskId,
                    reviewerId,
                    notes = task.Notes,
                });

                _context.AuditLogs.Add(new AuditLog
                {
                    DepartmentId = task.Document.Form!.DepartmentId,
                    UserId = reviewerId,
                    Action = "DocumentRejected",
                    ResourceType = nameof(FormSubmission),
                    ResourceId = task.DocumentId,
                    Details = rejectDetails,
                    CreatedAt = now,
                });
            }

            await _context.SaveChangesAsync();

            var msg = decision == ReviewDecision.Approved ? "Document approved." : "Document rejected.";
            return ApiResponse<bool>.SuccessResponse(true, msg);
        }
        catch (Exception ex)
        {
            return ApiResponse<bool>.ErrorResponse($"Failed to complete review: {ex.Message}");
        }
    }
}
