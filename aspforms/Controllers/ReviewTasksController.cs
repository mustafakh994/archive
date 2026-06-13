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
public class ReviewTasksController : ControllerBase
{
    private readonly IReviewTaskService _reviewTaskService;

    public ReviewTasksController(IReviewTaskService reviewTaskService)
    {
        _reviewTaskService = reviewTaskService;
    }

    /// <summary>Reviewer&apos;s queue: ReservedForReview and ReviewInProgress documents assigned via ReviewTask.</summary>
    [HttpGet("my-documents")]
    public async Task<ActionResult<ApiResponse<PagedResult<MyReviewDocumentRowDto>>>> GetMyReviewDocuments(
        [FromQuery] PaginationDto pagination)
    {
        if (!HttpContext.IsReviewer())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<PagedResult<MyReviewDocumentRowDto>>.ErrorResponse(
                "User id not found in token."));
        }

        var result = await _reviewTaskService.GetMyReviewDocumentsAsync(userId.Value, pagination);
        if (!result.Success)
        {
            return BadRequest(result);
        }

        return Ok(result);
    }

    /// <summary>Reviewer&apos;s history of completed reviews (Approved or Rejected).</summary>
    /// <param name="decision">Optional filter: "Approved" or "Rejected". When omitted both are returned.</param>
    [HttpGet("my-reviewed-documents")]
    public async Task<ActionResult<ApiResponse<PagedResult<MyReviewedDocumentRowDto>>>> GetMyReviewedDocuments(
        [FromQuery] PaginationDto pagination,
        [FromQuery] string? decision = null)
    {
        if (!HttpContext.IsReviewer())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<PagedResult<MyReviewedDocumentRowDto>>.ErrorResponse(
                "User id not found in token."));
        }

        var result = await _reviewTaskService.GetMyReviewedDocumentsAsync(userId.Value, decision, pagination);
        if (!result.Success)
        {
            return BadRequest(result);
        }

        return Ok(result);
    }

    /// <summary>Load document images, upload JSON, and transcription draft for Continue Review.</summary>
    [HttpGet("{reviewTaskId:guid}")]
    public async Task<ActionResult<ApiResponse<ReviewTaskDetailDto>>> GetReviewTask(Guid reviewTaskId)
    {
        if (!HttpContext.IsReviewer())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<ReviewTaskDetailDto>.ErrorResponse("User id not found in token."));
        }

        var result = await _reviewTaskService.GetReviewTaskDetailForReviewerAsync(reviewTaskId, userId.Value);
        if (!result.Success)
        {
            if (result.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
            {
                return NotFound(result);
            }

            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }

    [HttpPost("{reviewTaskId:guid}/start-review")]
    public async Task<ActionResult<ApiResponse<bool>>> StartReview(Guid reviewTaskId)
    {
        if (!HttpContext.IsReviewer())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<bool>.ErrorResponse("User id not found in token."));
        }

        var result = await _reviewTaskService.StartReviewAsync(reviewTaskId, userId.Value);
        if (!result.Success)
        {
            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }

    [HttpPost("{reviewTaskId:guid}/complete-review")]
    public async Task<ActionResult<ApiResponse<bool>>> CompleteReview(
        Guid reviewTaskId,
        [FromBody] CompleteReviewRequestDto? dto)
    {
        if (!HttpContext.IsReviewer())
        {
            return Forbid();
        }

        var userId = HttpContext.GetUserId();
        if (!userId.HasValue)
        {
            return BadRequest(ApiResponse<bool>.ErrorResponse("User id not found in token."));
        }

        dto ??= new CompleteReviewRequestDto();
        var result = await _reviewTaskService.CompleteReviewAsync(reviewTaskId, userId.Value, dto);
        if (!result.Success)
        {
            if (result.Message.Contains("not assigned", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(StatusCodes.Status403Forbidden, result);
            }

            return BadRequest(result);
        }

        return Ok(result);
    }
}
