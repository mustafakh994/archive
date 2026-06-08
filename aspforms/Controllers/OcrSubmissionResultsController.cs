using FormsManagementApi.Data;
using FormsManagementApi.DTOs;
using FormsManagementApi.Middleware;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FormsManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OcrSubmissionResultsController : ControllerBase
{
    private readonly ApplicationDbContext _dbContext;

    public OcrSubmissionResultsController(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<ApiResponse<PagedResult<OcrSubmissionResultListItemDto>>>> GetAll([FromQuery] OcrSubmissionResultsQueryDto query)
    {
        if (!HttpContext.IsSuperAdmin())
        {
            return Forbid("Only SuperAdmin can access OCR results.");
        }

        var page = query.Page <= 0 ? 1 : query.Page;
        var pageSize = query.PageSize <= 0 ? 10 : Math.Min(query.PageSize, 200);
        var search = query.Search?.Trim();
        var status = query.Status?.Trim();
        var model = query.Model?.Trim();

        var sql = _dbContext.OcrSubmissionResults
            .AsNoTracking()
            .Include(x => x.Submission)
            .ThenInclude(s => s.Form)
            .AsQueryable();

        if (query.SubmissionId.HasValue)
        {
            sql = sql.Where(x => x.SubmissionId == query.SubmissionId.Value);
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            sql = sql.Where(x => x.Status != null && EF.Functions.ILike(x.Status, status));
        }

        if (!string.IsNullOrWhiteSpace(model))
        {
            sql = sql.Where(x => x.OcrModel != null && EF.Functions.ILike(x.OcrModel, $"%{model}%"));
        }

        if (query.FromDate.HasValue)
        {
            sql = sql.Where(x => x.CreatedAt >= query.FromDate.Value);
        }

        if (query.ToDate.HasValue)
        {
            sql = sql.Where(x => x.CreatedAt <= query.ToDate.Value);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            sql = sql.Where(x =>
                (x.Submission.SubmitterEmail != null && EF.Functions.ILike(x.Submission.SubmitterEmail, $"%{search}%")) ||
                (x.Submission.Form != null && x.Submission.Form.Title != null && EF.Functions.ILike(x.Submission.Form.Title, $"%{search}%")) ||
                (x.AttachmentUrl != null && EF.Functions.ILike(x.AttachmentUrl, $"%{search}%")) ||
                (x.ExtractedTextPreview != null && EF.Functions.ILike(x.ExtractedTextPreview, $"%{search}%")) ||
                EF.Functions.ILike(x.SubmissionId.ToString(), $"%{search}%"));
        }

        sql = (query.SortBy ?? string.Empty).ToLowerInvariant() switch
        {
            "submissionid" => query.SortDescending ? sql.OrderByDescending(x => x.SubmissionId) : sql.OrderBy(x => x.SubmissionId),
            "status" => query.SortDescending ? sql.OrderByDescending(x => x.Status) : sql.OrderBy(x => x.Status),
            "model" => query.SortDescending ? sql.OrderByDescending(x => x.OcrModel) : sql.OrderBy(x => x.OcrModel),
            _ => query.SortDescending ? sql.OrderByDescending(x => x.CreatedAt) : sql.OrderBy(x => x.CreatedAt),
        };

        var totalItems = await sql.CountAsync();
        var items = await sql
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(x => new OcrSubmissionResultListItemDto
            {
                Id = x.Id,
                SubmissionId = x.SubmissionId,
                FormTitle = x.Submission.Form != null ? x.Submission.Form.Title : null,
                SubmitterEmail = x.Submission.SubmitterEmail,
                AttachmentUrl = x.AttachmentUrl,
                OcrModel = x.OcrModel,
                Status = x.Status,
                ExtractedTextPreview = x.ExtractedTextPreview,
                CreatedAt = x.CreatedAt,
            })
            .ToListAsync();

        var paged = new PagedResult<OcrSubmissionResultListItemDto>(items, totalItems, page, pageSize);
        return Ok(ApiResponse<PagedResult<OcrSubmissionResultListItemDto>>.SuccessResponse(paged, "OCR results loaded."));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<ApiResponse<OcrSubmissionResultDetailsDto>>> GetById(Guid id)
    {
        if (!HttpContext.IsSuperAdmin())
        {
            return Forbid("Only SuperAdmin can access OCR results.");
        }

        var item = await _dbContext.OcrSubmissionResults
            .AsNoTracking()
            .Include(x => x.Submission)
            .ThenInclude(s => s.Form)
            .Where(x => x.Id == id)
            .Select(x => new OcrSubmissionResultDetailsDto
            {
                Id = x.Id,
                SubmissionId = x.SubmissionId,
                FormTitle = x.Submission.Form != null ? x.Submission.Form.Title : null,
                SubmitterEmail = x.Submission.SubmitterEmail,
                AttachmentUrl = x.AttachmentUrl,
                OcrModel = x.OcrModel,
                Status = x.Status,
                ExtractedTextPreview = x.ExtractedTextPreview,
                RawResultJson = x.RawResultJson,
                CreatedAt = x.CreatedAt,
            })
            .FirstOrDefaultAsync();

        if (item is null)
        {
            return NotFound(ApiResponse<OcrSubmissionResultDetailsDto>.ErrorResponse("OCR result not found."));
        }

        return Ok(ApiResponse<OcrSubmissionResultDetailsDto>.SuccessResponse(item, "OCR result loaded."));
    }
}
