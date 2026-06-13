using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using FormsManagementApi.DTOs;
using FormsManagementApi.Middleware;
using FormsManagementApi.Services;

namespace FormsManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class TranscriptionTasksController : ControllerBase
{
    private readonly ITranscriptionTaskService _transcriptionTaskService;

    public TranscriptionTasksController(ITranscriptionTaskService transcriptionTaskService)
    {
        _transcriptionTaskService = transcriptionTaskService;
    }

    private bool IsTranscriptionActor() =>
        HttpContext.IsSuperAdmin() || HttpContext.IsDepartmentAdmin() || HttpContext.IsDataEntry();

    /// <summary>Loads document images, transcription template schema, and draft for the assigned user only.</summary>
    [HttpGet("{taskId:guid}/workspace")]
    public async Task<ActionResult<ApiResponse<TranscriptionWorkspaceDto>>> GetWorkspace(Guid taskId)
    {
        if (!IsTranscriptionActor())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<TranscriptionWorkspaceDto>.ErrorResponse("User id not found in token."));
        }

        var result = await _transcriptionTaskService.GetWorkspaceAsync(taskId, userId.Value);
        if (!result.Success)
        {
            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            if (result.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
            {
                return NotFound(result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }

    /// <summary>Persists draft transcription field values and moves workflow to in-progress when appropriate.</summary>
    [HttpPut("{taskId:guid}/draft")]
    public async Task<ActionResult<ApiResponse<bool>>> SaveDraft(Guid taskId, [FromBody] SaveTranscriptionDraftDto dto)
    {
        if (!IsTranscriptionActor())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<bool>.ErrorResponse("User id not found in token."));
        }

        var result = await _transcriptionTaskService.SaveDraftAsync(taskId, userId.Value, dto);
        if (!result.Success)
        {
            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            if (result.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
            {
                return NotFound(result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }

    /// <summary>Validates required fields, saves final transcription payload, locks editing, sets task to submitted-for-review, document to available-for-review.</summary>
    [HttpPost("{taskId:guid}/submit-for-review")]
    public async Task<ActionResult<ApiResponse<bool>>> SubmitForReview(
        Guid taskId,
        [FromBody] SubmitTranscriptionForReviewDto? dto)
    {
        if (!IsTranscriptionActor())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<bool>.ErrorResponse("User id not found in token."));
        }

        var result = await _transcriptionTaskService.SubmitForReviewAsync(taskId, userId.Value, dto);
        if (!result.Success)
        {
            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            if (result.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
            {
                return NotFound(result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }
}
